-- =============================================================================
-- LeaseLens — Supabase (Postgres) schema, invite-code RPCs, RLS, Storage
-- =============================================================================
-- 100% self-contained: paste this whole file into Supabase Dashboard → SQL Editor
-- of a fresh free project and click "Run". Safe to re-run (idempotent).
--
-- Access model (no accounts needed for the MVP):
--   * Every turnover has a random 8-character invite code shared by the landlord
--     and the tenant. Knowing the invite code (or the unguessable turnover UUID)
--     is the capability that grants access to that ONE turnover.
--   * The anon role gets NO direct table access. All reads/writes go through
--     SECURITY DEFINER RPCs (ll_push_turnover, ll_pull_turnover, ll_pull_by_invite)
--     that check the invite code, merge both parties' evidence, and refuse to
--     modify sealed reports.
--   * Photos/signatures live in the PRIVATE "leaselens-evidence" Storage bucket
--     under "<turnover_id>/...". Storage policies allow access only when the
--     request carries the matching invite code in the "x-ll-invite" header.
--   * RLS is enabled on every public table. Tables are only reachable through the
--     invite-checked SECURITY DEFINER RPCs, so there are intentionally no direct
--     table policies for anon/authenticated (default deny).
--
-- LeaseLens NEVER stores or moves security deposit funds.

create extension if not exists "pgcrypto";

-- ---------- organizations (landlord / PMC accounts, future billing) ----------
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  billing_email text,
  stripe_customer_id text,
  free_turnovers_remaining int not null default 10,
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'manager' check (role in ('owner', 'manager', 'inspector')),
  primary key (organization_id, user_id)
);

-- ---------- turnovers ----------
create table if not exists public.turnovers (
  id uuid primary key,
  organization_id uuid references public.organizations(id) on delete set null,
  invite_code text not null unique,
  kind text not null check (kind in ('move-in', 'move-out')),
  created_by uuid references auth.users(id) on delete set null,
  created_by_role text not null check (created_by_role in ('landlord', 'tenant')),
  property_address text not null,
  unit text,
  state_code text,
  lease_start date,
  lease_end date,
  landlord_name text not null,
  landlord_email text,
  tenant_name text not null,
  tenant_email text,
  linked_move_in_id uuid,
  sealed_at timestamptz,
  report_sha256 text check (report_sha256 is null or report_sha256 ~ '^[0-9a-f]{64}$'),
  reminder_30d_sent_at timestamptz,
  client_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint turnovers_invite_format check (invite_code ~ '^[A-Z0-9]{6,16}$'),
  constraint turnovers_seal_complete check ((sealed_at is null) = (report_sha256 is null))
);
-- upgrades for projects that ran the previous schema version
alter table public.turnovers add column if not exists client_updated_at timestamptz;
alter table public.turnovers alter column state_code type text;
create index if not exists turnovers_org_idx on public.turnovers(organization_id);
create index if not exists turnovers_invite_idx on public.turnovers(invite_code);
create index if not exists turnovers_lease_end_idx on public.turnovers(lease_end) where reminder_30d_sent_at is null;

create table if not exists public.turnover_participants (
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  party text not null check (party in ('landlord', 'tenant')),
  primary key (turnover_id, party)
);

-- ---------- rooms ----------
create table if not exists public.rooms (
  id uuid primary key,
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  name text not null,
  custom boolean not null default false,
  sort_order int not null default 0,
  unique (turnover_id, name)
);
create index if not exists rooms_turnover_idx on public.rooms(turnover_id);

-- ---------- evidence photos (bytes in Storage; metadata + SHA-256 here) ----------
create table if not exists public.evidence_photos (
  id uuid primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  storage_path text not null,             -- <turnover_id>/<room_id>/<photo_id>.jpg
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),          -- SHA-256 of the ORIGINAL captured file
  stored_sha256 text check (stored_sha256 is null or stored_sha256 ~ '^[0-9a-f]{64}$'), -- SHA-256 of the stored JPEG
  original_file_name text,
  original_bytes bigint,
  width int,
  height int,
  captured_at timestamptz not null,        -- UTC
  gps_lat double precision,
  gps_lng double precision,
  gps_accuracy_m real,
  condition text not null check (condition in ('Good', 'Pre-existing Wear', 'Damage Noted')),
  notes text,
  captured_by text not null check (captured_by in ('landlord', 'tenant')),
  created_at timestamptz not null default now()
);
alter table public.evidence_photos add column if not exists stored_sha256 text;
alter table public.evidence_photos add column if not exists original_file_name text;
alter table public.evidence_photos add column if not exists original_bytes bigint;
alter table public.evidence_photos add column if not exists width int;
alter table public.evidence_photos add column if not exists height int;
create index if not exists evidence_photos_turnover_idx on public.evidence_photos(turnover_id);
create index if not exists evidence_photos_room_idx on public.evidence_photos(room_id);

-- ---------- signatures ----------
create table if not exists public.signatures (
  id uuid primary key default gen_random_uuid(),
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  party text not null check (party in ('landlord', 'tenant')),
  signer_name text not null,
  storage_path text not null,             -- <turnover_id>/signatures/<party>.png
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz not null default now(),
  unique (turnover_id, party)
);
create index if not exists signatures_turnover_idx on public.signatures(turnover_id);

-- ---------- billing events (flat fees billed OUTSIDE the security deposit) ----------
create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  turnover_id uuid references public.turnovers(id) on delete set null,
  stripe_event_id text unique,
  kind text not null check (kind in ('per_turnover', 'portfolio_unit')),
  amount_cents int not null,
  created_at timestamptz not null default now()
);

-- ---------- helpers ----------
create or replace function public.turnover_is_sealed(t_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select sealed_at is not null from public.turnovers where id = t_id), false);
$$;

-- Invite code sent by the browser in the "x-ll-invite" request header (Storage requests).
create or replace function public.ll_request_invite()
returns text language sql stable set search_path = public as $$
  select upper(coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-ll-invite',
    ''
  ));
$$;

-- Storage access check: folder[1] is the turnover id and the header invite must match.
create or replace function public.ll_storage_can_access(object_name text, require_unsealed boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  folder text;
  inv text := public.ll_request_invite();
begin
  folder := (storage.foldername(object_name))[1];
  if folder is null or inv = '' then return false; end if;
  return exists (
    select 1 from public.turnovers t
    where t.id::text = folder
      and t.invite_code = inv
      and (not require_unsealed or t.sealed_at is null)
  );
end;
$$;

-- Sealed reports are immutable: block updates/deletes on sealed turnovers and their children.
create or replace function public.block_if_sealed()
returns trigger language plpgsql set search_path = public as $$
declare tid uuid;
begin
  if tg_table_name = 'turnovers' then
    if old.sealed_at is not null then raise exception 'Turnover % is sealed and immutable', old.id; end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  tid := case when tg_op = 'DELETE' then old.turnover_id else new.turnover_id end;
  if public.turnover_is_sealed(tid) then
    raise exception 'Turnover % is sealed and immutable', tid;
  end if;
  if tg_op = 'UPDATE' and old.turnover_id <> new.turnover_id and public.turnover_is_sealed(old.turnover_id) then
    raise exception 'Turnover % is sealed and immutable', old.turnover_id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists turnovers_sealed_guard on public.turnovers;
create trigger turnovers_sealed_guard before update or delete on public.turnovers
  for each row execute function public.block_if_sealed();
drop trigger if exists rooms_sealed_guard on public.rooms;
create trigger rooms_sealed_guard before insert or update or delete on public.rooms
  for each row execute function public.block_if_sealed();
drop trigger if exists photos_sealed_guard on public.evidence_photos;
create trigger photos_sealed_guard before insert or update or delete on public.evidence_photos
  for each row execute function public.block_if_sealed();
drop trigger if exists signatures_sealed_guard on public.signatures;
create trigger signatures_sealed_guard before insert or update or delete on public.signatures
  for each row execute function public.block_if_sealed();

-- ---------- Snapshot builder ----------
create or replace function public.ll_snapshot(t_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'turnover', jsonb_build_object(
      'id', t.id,
      'invite_code', t.invite_code,
      'kind', t.kind,
      'created_by_role', t.created_by_role,
      'property_address', t.property_address,
      'unit', t.unit,
      'state_code', t.state_code,
      'lease_start', t.lease_start,
      'lease_end', t.lease_end,
      'landlord_name', t.landlord_name,
      'landlord_email', t.landlord_email,
      'tenant_name', t.tenant_name,
      'tenant_email', t.tenant_email,
      'linked_move_in_id', t.linked_move_in_id,
      'sealed_at', t.sealed_at,
      'report_sha256', t.report_sha256,
      'created_at', t.created_at,
      'updated_at', t.updated_at,
      'client_updated_at', t.client_updated_at
    ),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'custom', r.custom, 'sort_order', r.sort_order)
                       order by r.sort_order, r.name)
      from public.rooms r where r.turnover_id = t.id), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'room_id', p.room_id, 'storage_path', p.storage_path, 'sha256', p.sha256,
        'stored_sha256', p.stored_sha256, 'original_file_name', p.original_file_name,
        'original_bytes', p.original_bytes, 'width', p.width, 'height', p.height,
        'captured_at', p.captured_at, 'gps_lat', p.gps_lat, 'gps_lng', p.gps_lng,
        'gps_accuracy_m', p.gps_accuracy_m, 'condition', p.condition, 'notes', p.notes,
        'captured_by', p.captured_by) order by p.captured_at, p.id)
      from public.evidence_photos p where p.turnover_id = t.id), '[]'::jsonb),
    'signatures', coalesce((
      select jsonb_agg(jsonb_build_object('party', s.party, 'signer_name', s.signer_name,
        'storage_path', s.storage_path, 'sha256', s.sha256, 'signed_at', s.signed_at) order by s.party)
      from public.signatures s where s.turnover_id = t.id), '[]'::jsonb)
  )
  from public.turnovers t where t.id = t_id;
$$;

-- ---------- Push (upsert + merge) ----------
-- payload = { turnover: {...client Turnover metadata...}, rooms: [{id,name,custom,sort_order}],
--             photos: [{id, room_id, storage_path, sha256, stored_sha256, ...}],
--             signatures: [{party, signer_name, storage_path, sha256, signed_at}],
--             seal: {report_sha256, sealed_at} | null }
-- Merge rules:
--   * rooms / photos: union by id (evidence from both phones is kept; nothing is deleted remotely)
--   * signatures: first signature per party wins (never overwritten)
--   * metadata: last writer wins by client updated_at, only while unsealed
--   * seal: applied only when both parties have signed; once sealed nothing changes
create or replace function public.ll_push_turnover(p_invite text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv text := upper(trim(coalesce(p_invite, '')));
  m jsonb := p_payload -> 'turnover';
  v_id uuid;
  existing public.turnovers%rowtype;
  r jsonb;
  s jsonb;
  v_seal jsonb := p_payload -> 'seal';
  v_both boolean;
begin
  if m is null then raise exception 'payload.turnover is required'; end if;
  v_id := (m ->> 'id')::uuid;
  if v_inv = '' or v_inv <> upper(coalesce(m ->> 'invite_code', '')) then
    raise exception 'Invite code mismatch' using errcode = '42501';
  end if;

  select * into existing from public.turnovers where id = v_id for update;

  if found and existing.invite_code <> v_inv then
    raise exception 'Invite code mismatch' using errcode = '42501';
  end if;
  if exists (select 1 from public.turnovers where invite_code = v_inv and id <> v_id) then
    raise exception 'Invite code already used by another turnover' using errcode = '23505';
  end if;

  if not found then
    insert into public.turnovers (id, invite_code, kind, created_by_role, property_address, unit, state_code,
      lease_start, lease_end, landlord_name, landlord_email, tenant_name, tenant_email, linked_move_in_id,
      client_updated_at, created_at)
    values (v_id, v_inv, m ->> 'kind', coalesce(m ->> 'created_by_role', 'landlord'), m ->> 'property_address',
      nullif(m ->> 'unit', ''), nullif(m ->> 'state_code', ''),
      nullif(m ->> 'lease_start', '')::date, nullif(m ->> 'lease_end', '')::date,
      m ->> 'landlord_name', nullif(m ->> 'landlord_email', ''), m ->> 'tenant_name', nullif(m ->> 'tenant_email', ''),
      nullif(m ->> 'linked_move_in_id', '')::uuid,
      nullif(m ->> 'updated_at', '')::timestamptz, coalesce(nullif(m ->> 'created_at', '')::timestamptz, now()));
  elsif existing.sealed_at is null then
    if existing.client_updated_at is null
       or nullif(m ->> 'updated_at', '')::timestamptz is null
       or nullif(m ->> 'updated_at', '')::timestamptz >= existing.client_updated_at then
      update public.turnovers set
        property_address = coalesce(m ->> 'property_address', property_address),
        unit = nullif(m ->> 'unit', ''),
        state_code = nullif(m ->> 'state_code', ''),
        lease_start = nullif(m ->> 'lease_start', '')::date,
        lease_end = nullif(m ->> 'lease_end', '')::date,
        landlord_name = coalesce(m ->> 'landlord_name', landlord_name),
        landlord_email = nullif(m ->> 'landlord_email', ''),
        tenant_name = coalesce(m ->> 'tenant_name', tenant_name),
        tenant_email = nullif(m ->> 'tenant_email', ''),
        linked_move_in_id = coalesce(nullif(m ->> 'linked_move_in_id', '')::uuid, linked_move_in_id),
        client_updated_at = coalesce(nullif(m ->> 'updated_at', '')::timestamptz, now()),
        updated_at = now()
      where id = v_id;
    end if;
  end if;

  -- children only while unsealed
  if not public.turnover_is_sealed(v_id) then
    -- rooms: union by id; a room with the same name but a different id (the other phone
    -- re-created it) is skipped here and its photos are mapped by room_name below.
    for r in select * from jsonb_array_elements(coalesce(p_payload -> 'rooms', '[]'::jsonb)) loop
      insert into public.rooms (id, turnover_id, name, custom, sort_order)
      values ((r ->> 'id')::uuid, v_id, r ->> 'name', coalesce((r ->> 'custom')::boolean, false),
              coalesce((r ->> 'sort_order')::int, 0))
      on conflict do nothing;
    end loop;

    for r in select * from jsonb_array_elements(coalesce(p_payload -> 'photos', '[]'::jsonb)) loop
      insert into public.evidence_photos (id, room_id, turnover_id, storage_path, sha256, stored_sha256,
        original_file_name, original_bytes, width, height, captured_at, gps_lat, gps_lng, gps_accuracy_m,
        condition, notes, captured_by)
      select (r ->> 'id')::uuid,
             coalesce((select id from public.rooms where id = (r ->> 'room_id')::uuid and turnover_id = v_id),
                      (select id from public.rooms where turnover_id = v_id and name = r ->> 'room_name')),
             v_id, r ->> 'storage_path', lower(r ->> 'sha256'), lower(nullif(r ->> 'stored_sha256', '')),
             r ->> 'original_file_name', nullif(r ->> 'original_bytes', '')::bigint,
             nullif(r ->> 'width', '')::int, nullif(r ->> 'height', '')::int,
             (r ->> 'captured_at')::timestamptz,
             nullif(r ->> 'gps_lat', '')::double precision, nullif(r ->> 'gps_lng', '')::double precision,
             nullif(r ->> 'gps_accuracy_m', '')::real,
             r ->> 'condition', nullif(r ->> 'notes', ''), coalesce(r ->> 'captured_by', 'tenant')
      where coalesce((select id from public.rooms where id = (r ->> 'room_id')::uuid and turnover_id = v_id),
                     (select id from public.rooms where turnover_id = v_id and name = r ->> 'room_name')) is not null
      on conflict (id) do nothing;
    end loop;

    for s in select * from jsonb_array_elements(coalesce(p_payload -> 'signatures', '[]'::jsonb)) loop
      insert into public.signatures (turnover_id, party, signer_name, storage_path, sha256, signed_at)
      values (v_id, s ->> 'party', s ->> 'signer_name', s ->> 'storage_path', lower(s ->> 'sha256'),
              (s ->> 'signed_at')::timestamptz)
      on conflict (turnover_id, party) do nothing;
    end loop;

    if v_seal is not null and jsonb_typeof(v_seal) = 'object' then
      select count(distinct party) = 2 into v_both from public.signatures where turnover_id = v_id;
      if v_both then
        update public.turnovers
          set sealed_at = (v_seal ->> 'sealed_at')::timestamptz,
              report_sha256 = lower(v_seal ->> 'report_sha256'),
              updated_at = now()
          where id = v_id and sealed_at is null;
      end if;
    end if;
  end if;

  return public.ll_snapshot(v_id);
end;
$$;

-- ---------- Pull ----------
create or replace function public.ll_pull_turnover(p_id uuid, p_invite text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inv text := upper(trim(coalesce(p_invite, '')));
begin
  if not exists (select 1 from public.turnovers where id = p_id and invite_code = v_inv) then
    return null;
  end if;
  return public.ll_snapshot(p_id);
end;
$$;

create or replace function public.ll_pull_by_invite(p_invite text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.turnovers where invite_code = upper(trim(coalesce(p_invite, '')));
  if v_id is null then return null; end if;
  return public.ll_snapshot(v_id);
end;
$$;

-- ---------- Privileges: no direct table access for API roles ----------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.turnovers enable row level security;
alter table public.turnover_participants enable row level security;
alter table public.rooms enable row level security;
alter table public.evidence_photos enable row level security;
alter table public.signatures enable row level security;
alter table public.billing_events enable row level security;

-- Remove any legacy direct-access policies from the previous schema version.
drop policy if exists "members read their organizations" on public.organizations;
drop policy if exists "members read membership" on public.organization_members;
drop policy if exists "participants read turnovers" on public.turnovers;
drop policy if exists "authenticated users create turnovers" on public.turnovers;
drop policy if exists "participants update unsealed turnovers" on public.turnovers;
drop policy if exists "participants read participant rows" on public.turnover_participants;
drop policy if exists "participants manage participant rows" on public.turnover_participants;
drop policy if exists "participants read rooms" on public.rooms;
drop policy if exists "participants write rooms" on public.rooms;
drop policy if exists "participants read photos" on public.evidence_photos;
drop policy if exists "participants add photos" on public.evidence_photos;
drop policy if exists "participants delete unsealed photos" on public.evidence_photos;
drop policy if exists "participants read signatures" on public.signatures;
drop policy if exists "participants add signatures" on public.signatures;
drop policy if exists "org members read billing" on public.billing_events;
drop policy if exists "participants read evidence objects" on storage.objects;
drop policy if exists "participants upload evidence objects" on storage.objects;

revoke all on public.organizations, public.organization_members, public.turnovers, public.turnover_participants,
  public.rooms, public.evidence_photos, public.signatures, public.billing_events from anon, authenticated;

revoke all on function public.ll_snapshot(uuid) from public, anon, authenticated;
-- Internal helpers: only called from SECURITY DEFINER RPCs, triggers, and Storage policies
-- (which run as the definer/owner), so API roles do not need direct EXECUTE.
revoke all on function public.turnover_is_sealed(uuid) from public, anon, authenticated;
revoke all on function public.ll_request_invite() from public, anon, authenticated;
revoke all on function public.ll_push_turnover(text, jsonb) from public;
revoke all on function public.ll_pull_turnover(uuid, text) from public;
revoke all on function public.ll_pull_by_invite(text) from public;
grant execute on function public.ll_push_turnover(text, jsonb) to anon, authenticated;
grant execute on function public.ll_pull_turnover(uuid, text) to anon, authenticated;
grant execute on function public.ll_pull_by_invite(text) to anon, authenticated;

-- Future signed-in org dashboards can add their own policies; none are granted to anon.

-- ---------- Storage bucket for evidence (private) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leaselens-evidence', 'leaselens-evidence', false, 10485760, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false;

drop policy if exists "ll evidence read with invite" on storage.objects;
create policy "ll evidence read with invite" on storage.objects for select to anon, authenticated
  using (bucket_id = 'leaselens-evidence' and public.ll_storage_can_access(name, false));

drop policy if exists "ll evidence upload with invite" on storage.objects;
create policy "ll evidence upload with invite" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'leaselens-evidence' and public.ll_storage_can_access(name, true));

-- UPDATE is required by Supabase Storage for upsert / overwrite requests, but evidence must be
-- write-once: the policy exists (scoped to the bucket, roles anon + authenticated) yet its
-- condition is always false, so no client can overwrite an uploaded photo or signature.
-- There is deliberately no DELETE policy either.
drop policy if exists "ll evidence no overwrite" on storage.objects;
create policy "ll evidence no overwrite" on storage.objects for update to anon, authenticated
  using (bucket_id = 'leaselens-evidence' and false)
  with check (bucket_id = 'leaselens-evidence' and false);

-- =============================================================================
-- Phase 1 retention & PMC pilot
-- =============================================================================
-- Phase 1 retention & PMC pilot migration
-- 1. Anonymous funnel events table + rate-limited RPC + non-anon reporting view
create table if not exists public.events (
  id bigint generated always as identity primary key,
  device_id text not null check (char_length(device_id) between 8 and 64 and device_id ~ '^[a-zA-Z0-9_-]+$'),
  event_name text not null check (event_name in (
    'turnover_created',
    'photos_added',
    'invite_shared',
    'invite_accepted',
    'sealed',
    'pdf_downloaded',
    'pricing_viewed',
    'checkout_returned',
    'pilot_signup',
    'guide_cta_clicked',
    'footer_link_opened'
  )),
  turnover_id uuid,
  props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 1024),
  created_at timestamptz not null default now()
);

create index if not exists events_device_created_idx on public.events (device_id, created_at desc);
create index if not exists events_created_event_idx on public.events (created_at desc, event_name);

alter table public.events enable row level security;

create or replace function public.ll_track_event(
  p_device_id text,
  p_event_name text,
  p_turnover_id uuid default null,
  p_props jsonb default '{}'::jsonb
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_device text := trim(coalesce(p_device_id, ''));
  v_event text := trim(coalesce(p_event_name, ''));
  v_props jsonb := '{}'::jsonb;
  v_recent int;
  v_daily int;
begin
  if char_length(v_device) < 8 or char_length(v_device) > 64 or v_device !~ '^[a-zA-Z0-9_-]+$' then
    return false;
  end if;

  if v_event not in (
    'turnover_created',
    'photos_added',
    'invite_shared',
    'invite_accepted',
    'sealed',
    'pdf_downloaded',
    'pricing_viewed',
    'checkout_returned',
    'pilot_signup',
    'guide_cta_clicked',
    'footer_link_opened'
  ) then
    return false;
  end if;

  select count(*) into v_recent
  from public.events
  where device_id = v_device
    and created_at >= now() - interval '1 minute';
  if v_recent >= 60 then
    return false;
  end if;

  select count(*) into v_daily
  from public.events
  where device_id = v_device
    and created_at >= now() - interval '24 hours';
  if v_daily >= 500 then
    return false;
  end if;

  if p_props is not null and jsonb_typeof(p_props) = 'object' and pg_column_size(p_props) <= 512 then
    v_props := p_props - 'email' - 'name' - 'address' - 'phone' - 'ip' - 'ip_address';
  end if;

  insert into public.events (device_id, event_name, turnover_id, props)
  values (v_device, v_event, p_turnover_id, v_props);
  return true;
end;
$$;

create or replace view public.ll_funnel_daily
with (security_invoker = true) as
select
  (created_at at time zone 'UTC')::date as day_utc,
  event_name,
  count(*)::bigint as event_count,
  count(distinct device_id)::bigint as unique_devices
from public.events
group by 1, 2
order by 1 desc, 2 asc;

revoke all on public.ll_funnel_daily from public, anon, authenticated;

-- 2. PMC 10-turnover pilot columns & RPCs
alter table public.organizations add column if not exists org_code text unique;
alter table public.organizations add column if not exists units_managed int check (units_managed is null or (units_managed >= 1 and units_managed <= 100000));

create or replace function public.ll_pilot_signup(
  p_company_name text,
  p_units_managed int,
  p_work_email text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := trim(coalesce(p_company_name, ''));
  v_email text := nullif(trim(coalesce(p_work_email, '')), '');
  v_code text;
  v_org public.organizations%rowtype;
  v_tries int := 0;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Company name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if p_units_managed is null or p_units_managed < 1 or p_units_managed > 100000 then
    raise exception 'Units managed must be between 1 and 100000' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or position('@' in v_email) < 2) then
    raise exception 'Work email looks invalid' using errcode = '22023';
  end if;

  loop
    v_tries := v_tries + 1;
    v_code := 'PMC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    exit when not exists (select 1 from public.organizations where org_code = v_code);
    if v_tries > 10 then
      raise exception 'Could not generate unique org code';
    end if;
  end loop;

  insert into public.organizations (name, units_managed, billing_email, org_code, free_turnovers_remaining)
  values (v_name, p_units_managed, v_email, v_code, 10)
  returning * into v_org;

  return jsonb_build_object(
    'org_id', v_org.id,
    'org_code', v_org.org_code,
    'company_name', v_org.name,
    'units_managed', v_org.units_managed,
    'free_turnovers_remaining', v_org.free_turnovers_remaining,
    'total_free_turnovers', 10
  );
end;
$$;

create or replace function public.ll_get_pilot_org(p_org_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org_code', o.org_code,
    'company_name', o.name,
    'units_managed', o.units_managed,
    'free_turnovers_remaining', o.free_turnovers_remaining,
    'total_free_turnovers', 10
  )
  from public.organizations o
  where o.org_code = upper(trim(coalesce(p_org_code, '')));
$$;

-- 3. Invite loop: participant acceptance tracking
alter table public.turnover_participants add column if not exists accepted_at timestamptz not null default now();

create or replace function public.ll_snapshot_turnover(t_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'turnover', jsonb_build_object(
      'id', t.id,
      'invite_code', t.invite_code,
      'kind', t.kind,
      'created_by_role', t.created_by_role,
      'property_address', t.property_address,
      'unit', t.unit,
      'state_code', t.state_code,
      'lease_start', t.lease_start,
      'lease_end', t.lease_end,
      'landlord_name', t.landlord_name,
      'landlord_email', t.landlord_email,
      'tenant_name', t.tenant_name,
      'tenant_email', t.tenant_email,
      'linked_move_in_id', t.linked_move_in_id,
      'sealed_at', t.sealed_at,
      'report_sha256', t.report_sha256,
      'created_at', t.created_at,
      'updated_at', t.updated_at,
      'client_updated_at', t.client_updated_at,
      'org_code', o.org_code,
      'org_free_remaining', o.free_turnovers_remaining
    ),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'custom', r.custom, 'sort_order', r.sort_order)
                       order by r.sort_order, r.name)
      from public.rooms r where r.turnover_id = t.id), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'room_id', p.room_id, 'storage_path', p.storage_path, 'sha256', p.sha256,
        'stored_sha256', p.stored_sha256, 'original_file_name', p.original_file_name,
        'original_bytes', p.original_bytes, 'width', p.width, 'height', p.height,
        'captured_at', p.captured_at, 'gps_lat', p.gps_lat, 'gps_lng', p.gps_lng,
        'gps_accuracy_m', p.gps_accuracy_m, 'condition', p.condition, 'notes', p.notes,
        'captured_by', p.captured_by) order by p.captured_at, p.id)
      from public.evidence_photos p where p.turnover_id = t.id), '[]'::jsonb),
    'signatures', coalesce((
      select jsonb_agg(jsonb_build_object('party', s.party, 'signer_name', s.signer_name,
        'storage_path', s.storage_path, 'sha256', s.sha256, 'signed_at', s.signed_at) order by s.party)
      from public.signatures s where s.turnover_id = t.id), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object('role', pt.party, 'accepted_at', pt.accepted_at) order by pt.accepted_at, pt.party)
      from public.turnover_participants pt where pt.turnover_id = t.id), '[]'::jsonb)
  )
  from public.turnovers t
  left join public.organizations o on o.id = t.organization_id
  where t.id = t_id;
$$;

create or replace function public.ll_accept_invite(p_invite text, p_role text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv text := upper(trim(coalesce(p_invite, '')));
  v_t public.turnovers%rowtype;
  v_party text;
begin
  select * into v_t from public.turnovers where invite_code = v_inv;
  if not found then
    return null;
  end if;

  if p_role in ('landlord', 'tenant') then
    v_party := p_role;
  elsif v_t.created_by_role = 'landlord' then
    v_party := 'tenant';
  else
    v_party := 'landlord';
  end if;

  insert into public.turnover_participants (turnover_id, party, accepted_at)
  values (v_t.id, v_party, now())
  on conflict (turnover_id, party) do nothing;

  return public.ll_snapshot_turnover(v_t.id);
end;
$$;

-- Update ll_push_turnover to enforce PMC free turnover quota on new turnovers and record creator participant
create or replace function public.ll_push_turnover(p_invite text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv text := upper(trim(coalesce(p_invite, '')));
  m jsonb := p_payload -> 'turnover';
  v_id uuid;
  existing public.turnovers%rowtype;
  v_org_code text := nullif(upper(trim(coalesce(m ->> 'org_code', ''))), '');
  v_org public.organizations%rowtype;
  v_org_id uuid := null;
  r jsonb;
  s jsonb;
  v_seal jsonb := p_payload -> 'seal';
  v_both boolean;
begin
  if m is null then raise exception 'payload.turnover is required'; end if;
  v_id := (m ->> 'id')::uuid;
  if v_inv = '' or v_inv <> upper(coalesce(m ->> 'invite_code', '')) then
    raise exception 'Invite code mismatch' using errcode = '42501';
  end if;

  select * into existing from public.turnovers where id = v_id for update;

  if found and existing.invite_code <> v_inv then
    raise exception 'Invite code mismatch' using errcode = '42501';
  end if;
  if exists (select 1 from public.turnovers where invite_code = v_inv and id <> v_id) then
    raise exception 'Invite code already used by another turnover' using errcode = '23505';
  end if;

  if not found then
    if v_org_code is not null then
      select * into v_org from public.organizations where org_code = v_org_code for update;
      if found then
        if v_org.free_turnovers_remaining <= 0 then
          raise exception 'ORG_PILOT_EXHAUSTED' using errcode = 'P0001';
        end if;
        update public.organizations
        set free_turnovers_remaining = free_turnovers_remaining - 1
        where id = v_org.id;
        v_org_id := v_org.id;
      end if;
    end if;

    insert into public.turnovers (id, organization_id, invite_code, kind, created_by_role, property_address, unit, state_code,
      lease_start, lease_end, landlord_name, landlord_email, tenant_name, tenant_email, linked_move_in_id,
      client_updated_at, created_at)
    values (v_id, v_org_id, v_inv, m ->> 'kind', coalesce(m ->> 'created_by_role', 'landlord'), m ->> 'property_address',
      nullif(m ->> 'unit', ''), nullif(m ->> 'state_code', ''),
      nullif(m ->> 'lease_start', '')::date, nullif(m ->> 'lease_end', '')::date,
      m ->> 'landlord_name', nullif(m ->> 'landlord_email', ''), m ->> 'tenant_name', nullif(m ->> 'tenant_email', ''),
      nullif(m ->> 'linked_move_in_id', '')::uuid,
      nullif(m ->> 'updated_at', '')::timestamptz, coalesce(nullif(m ->> 'created_at', '')::timestamptz, now()));

    insert into public.turnover_participants (turnover_id, party, accepted_at)
    values (v_id, coalesce(m ->> 'created_by_role', 'landlord'), now())
    on conflict (turnover_id, party) do nothing;
  elsif existing.sealed_at is null then
    if existing.client_updated_at is null
       or nullif(m ->> 'updated_at', '')::timestamptz is null
       or nullif(m ->> 'updated_at', '')::timestamptz >= existing.client_updated_at then
      update public.turnovers set
        property_address = coalesce(m ->> 'property_address', property_address),
        unit = nullif(m ->> 'unit', ''),
        state_code = nullif(m ->> 'state_code', ''),
        lease_start = nullif(m ->> 'lease_start', '')::date,
        lease_end = nullif(m ->> 'lease_end', '')::date,
        landlord_name = coalesce(m ->> 'landlord_name', landlord_name),
        landlord_email = nullif(m ->> 'landlord_email', ''),
        tenant_name = coalesce(m ->> 'tenant_name', tenant_name),
        tenant_email = nullif(m ->> 'tenant_email', ''),
        linked_move_in_id = coalesce(nullif(m ->> 'linked_move_in_id', '')::uuid, linked_move_in_id),
        client_updated_at = nullif(m ->> 'updated_at', '')::timestamptz,
        updated_at = now()
      where id = v_id;
    end if;
  end if;

  if existing.sealed_at is null then
    for r in select * from jsonb_array_elements(coalesce(p_payload -> 'rooms', '[]'::jsonb)) loop
      insert into public.rooms (id, turnover_id, name, custom, sort_order)
      values ((r ->> 'id')::uuid, v_id, r ->> 'name', coalesce((r ->> 'custom')::boolean, false),
              coalesce((r ->> 'sort_order')::int, 0))
      on conflict (turnover_id, name) do nothing;
    end loop;

    for r in select * from jsonb_array_elements(coalesce(p_payload -> 'photos', '[]'::jsonb)) loop
      insert into public.evidence_photos (
        id, room_id, turnover_id, storage_path, sha256, stored_sha256, original_file_name, original_bytes,
        width, height, captured_at, gps_lat, gps_lng, gps_accuracy_m, condition, notes, captured_by)
      select
        (r ->> 'id')::uuid,
        coalesce((select id from public.rooms where id = (r ->> 'room_id')::uuid and turnover_id = v_id),
                 (select id from public.rooms where turnover_id = v_id and name = r ->> 'room_name' limit 1)),
        v_id, r ->> 'storage_path', r ->> 'sha256', nullif(r ->> 'stored_sha256', ''),
        r ->> 'original_file_name', nullif(r ->> 'original_bytes', '')::bigint,
        nullif(r ->> 'width', '')::int, nullif(r ->> 'height', '')::int,
        (r ->> 'captured_at')::timestamptz,
        nullif(r ->> 'gps_lat', '')::double precision, nullif(r ->> 'gps_lng', '')::double precision,
        nullif(r ->> 'gps_accuracy_m', '')::real,
        r ->> 'condition', nullif(r ->> 'notes', ''), r ->> 'captured_by'
      where exists (select 1 from public.rooms where turnover_id = v_id
                    and (id = (r ->> 'room_id')::uuid or name = r ->> 'room_name'))
      on conflict (id) do nothing;
    end loop;

    for s in select * from jsonb_array_elements(coalesce(p_payload -> 'signatures', '[]'::jsonb)) loop
      insert into public.signatures (turnover_id, party, signer_name, storage_path, sha256, signed_at)
      values (v_id, s ->> 'party', s ->> 'signer_name', s ->> 'storage_path', s ->> 'sha256',
              coalesce((s ->> 'signed_at')::timestamptz, now()))
      on conflict (turnover_id, party) do nothing;
    end loop;

    if v_seal is not null and v_seal <> 'null'::jsonb and (v_seal ->> 'report_sha256') is not null then
      select (exists (select 1 from public.signatures where turnover_id = v_id and party = 'tenant')
          and exists (select 1 from public.signatures where turnover_id = v_id and party = 'landlord'))
      into v_both;
      if v_both then
        update public.turnovers
        set sealed_at = coalesce((v_seal ->> 'sealed_at')::timestamptz, now()),
            report_sha256 = v_seal ->> 'report_sha256',
            updated_at = now()
        where id = v_id and sealed_at is null;
      end if;
    end if;
  end if;

  return public.ll_snapshot_turnover(v_id);
end;
$$;

-- Hardened grants: revoke internal helpers, grant only public RPCs
revoke all on function public.ll_snapshot_turnover(uuid) from public, anon, authenticated;
revoke all on function public.ll_track_event(text, text, uuid, jsonb) from public;
revoke all on function public.ll_pilot_signup(text, int, text) from public;
revoke all on function public.ll_get_pilot_org(text) from public;
revoke all on function public.ll_accept_invite(text, text) from public;
revoke all on function public.ll_push_turnover(text, jsonb) from public;

grant execute on function public.ll_track_event(text, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.ll_pilot_signup(text, int, text) to anon, authenticated;
grant execute on function public.ll_get_pilot_org(text) to anon, authenticated;
grant execute on function public.ll_accept_invite(text, text) to anon, authenticated;
grant execute on function public.ll_push_turnover(text, jsonb) to anon, authenticated;

-- LeaseLens — Supabase (Postgres) schema + Row Level Security
-- Apply in Supabase Dashboard → SQL Editor, or: supabase db push
-- Photos live in a private Storage bucket (or Cloudflare R2); only metadata + SHA-256 live here.
-- LeaseLens NEVER stores or moves security deposit funds.

create extension if not exists "pgcrypto";

-- ---------- organizations (landlord / PMC accounts) ----------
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
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  invite_code text not null unique,
  kind text not null check (kind in ('move-in', 'move-out')),
  created_by uuid references auth.users(id) on delete set null,
  created_by_role text not null check (created_by_role in ('landlord', 'tenant')),
  property_address text not null,
  unit text,
  state_code char(2),
  lease_start date,
  lease_end date,
  landlord_name text not null,
  landlord_email text,
  tenant_name text not null,
  tenant_email text,
  linked_move_in_id uuid references public.turnovers(id) on delete set null,
  sealed_at timestamptz,
  report_sha256 text check (report_sha256 is null or report_sha256 ~ '^[0-9a-f]{64}$'),
  reminder_30d_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists turnovers_org_idx on public.turnovers(organization_id);
create index if not exists turnovers_lease_end_idx on public.turnovers(lease_end) where reminder_30d_sent_at is null;

-- Participants (tenant / landlord) who can access a turnover, keyed by auth user or invited email
create table if not exists public.turnover_participants (
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  party text not null check (party in ('landlord', 'tenant')),
  primary key (turnover_id, party)
);

-- ---------- rooms ----------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  name text not null,
  custom boolean not null default false,
  sort_order int not null default 0,
  unique (turnover_id, name)
);

-- ---------- evidence photos ----------
create table if not exists public.evidence_photos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  storage_path text not null,             -- e.g. turnovers/<id>/<room>/<photo>.jpg
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null,        -- UTC
  gps_lat double precision,
  gps_lng double precision,
  gps_accuracy_m real,
  condition text not null check (condition in ('Good', 'Pre-existing Wear', 'Damage Noted')),
  notes text,
  captured_by text not null check (captured_by in ('landlord', 'tenant')),
  created_at timestamptz not null default now()
);
create index if not exists evidence_photos_turnover_idx on public.evidence_photos(turnover_id);

-- ---------- signatures ----------
create table if not exists public.signatures (
  id uuid primary key default gen_random_uuid(),
  turnover_id uuid not null references public.turnovers(id) on delete cascade,
  party text not null check (party in ('landlord', 'tenant')),
  signer_name text not null,
  storage_path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz not null default now(),
  unique (turnover_id, party)
);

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
create or replace function public.can_access_turnover(t_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.turnovers t
    where t.id = t_id and (
      t.created_by = auth.uid()
      or exists (select 1 from public.organization_members m
                 where m.organization_id = t.organization_id and m.user_id = auth.uid())
      or exists (select 1 from public.turnover_participants p
                 where p.turnover_id = t.id and (p.user_id = auth.uid()
                   or lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))))
    )
  );
$$;

create or replace function public.turnover_is_sealed(t_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select sealed_at is not null from public.turnovers where id = t_id), false);
$$;

-- Sealed reports are immutable: block updates/deletes on sealed turnovers and their children.
create or replace function public.block_if_sealed()
returns trigger language plpgsql as $$
declare tid uuid;
begin
  tid := case when tg_table_name = 'turnovers' then coalesce(old.id, new.id) else coalesce(old.turnover_id, new.turnover_id) end;
  if tg_table_name = 'turnovers' then
    if old.sealed_at is not null then raise exception 'Turnover % is sealed and immutable', tid; end if;
  elsif public.turnover_is_sealed(tid) then
    raise exception 'Turnover % is sealed and immutable', tid;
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

-- ---------- Row Level Security ----------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.turnovers enable row level security;
alter table public.turnover_participants enable row level security;
alter table public.rooms enable row level security;
alter table public.evidence_photos enable row level security;
alter table public.signatures enable row level security;
alter table public.billing_events enable row level security;

create policy "members read their organizations" on public.organizations for select
  using (exists (select 1 from public.organization_members m where m.organization_id = id and m.user_id = auth.uid()));

create policy "members read membership" on public.organization_members for select
  using (user_id = auth.uid());

create policy "participants read turnovers" on public.turnovers for select
  using (public.can_access_turnover(id));
create policy "authenticated users create turnovers" on public.turnovers for insert
  with check (auth.uid() is not null and created_by = auth.uid());
create policy "participants update unsealed turnovers" on public.turnovers for update
  using (public.can_access_turnover(id) and sealed_at is null);

create policy "participants read participant rows" on public.turnover_participants for select
  using (public.can_access_turnover(turnover_id));
create policy "participants manage participant rows" on public.turnover_participants for insert
  with check (public.can_access_turnover(turnover_id));

create policy "participants read rooms" on public.rooms for select
  using (public.can_access_turnover(turnover_id));
create policy "participants write rooms" on public.rooms for all
  using (public.can_access_turnover(turnover_id) and not public.turnover_is_sealed(turnover_id))
  with check (public.can_access_turnover(turnover_id) and not public.turnover_is_sealed(turnover_id));

create policy "participants read photos" on public.evidence_photos for select
  using (public.can_access_turnover(turnover_id));
create policy "participants add photos" on public.evidence_photos for insert
  with check (public.can_access_turnover(turnover_id) and not public.turnover_is_sealed(turnover_id));
create policy "participants delete unsealed photos" on public.evidence_photos for delete
  using (public.can_access_turnover(turnover_id) and not public.turnover_is_sealed(turnover_id));

create policy "participants read signatures" on public.signatures for select
  using (public.can_access_turnover(turnover_id));
create policy "participants add signatures" on public.signatures for insert
  with check (public.can_access_turnover(turnover_id) and not public.turnover_is_sealed(turnover_id));

create policy "org members read billing" on public.billing_events for select
  using (exists (select 1 from public.organization_members m
                 where m.organization_id = billing_events.organization_id and m.user_id = auth.uid()));

-- ---------- Storage bucket for evidence ----------
insert into storage.buckets (id, name, public) values ('leaselens-evidence', 'leaselens-evidence', false)
  on conflict (id) do nothing;
-- Object path convention: <turnover_id>/<room_id>/<photo_id>.jpg
create policy "participants read evidence objects" on storage.objects for select
  using (bucket_id = 'leaselens-evidence' and public.can_access_turnover(((storage.foldername(name))[1])::uuid));
create policy "participants upload evidence objects" on storage.objects for insert
  with check (bucket_id = 'leaselens-evidence' and public.can_access_turnover(((storage.foldername(name))[1])::uuid));

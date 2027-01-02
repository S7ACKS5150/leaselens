/**
 * LeaseLens — Supabase cloud sync (offline-first).
 *
 * IndexedDB remains the source of truth on each phone. When VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY are configured and the device is online, local saves are
 * pushed to Supabase in the background and the other party's phone pulls the merged
 * turnover (metadata, rooms, hashed photos, signatures, seal) by invite code or id.
 *
 * Access is capability-based: the random invite code (sent as RPC args and as the
 * "x-ll-invite" Storage header) unlocks exactly one turnover. See supabase/schema.sql.
 *
 * Tamper evidence: a sealed local report is never modified by a pull. A pulled sealed
 * report is accepted only if its seal recomputes correctly and every downloaded photo /
 * signature matches its recorded SHA-256.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EvidencePhoto, ParticipantRecord, Role, Room, SignatureRecord, SignerRole, Turnover } from "../types";
import { updatePilotRemaining } from "./pilot";
import { getTurnover, listTurnovers, saveTurnover } from "./storage";
import { sha256Blob, sha256DataUrl } from "./hash";
import { verifyReportSeal } from "./seal";

export const EVIDENCE_BUCKET = "leaselens-evidence";
export const INVITE_HEADER = "x-ll-invite";

// ---------------------------------------------------------------- config

export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

export function readSupabaseEnv(env: Record<string, unknown> = import.meta.env as unknown as Record<string, unknown>): SupabaseEnv {
  const url = typeof env.VITE_SUPABASE_URL === "string" ? env.VITE_SUPABASE_URL.trim() : "";
  const anonKey = typeof env.VITE_SUPABASE_ANON_KEY === "string" ? env.VITE_SUPABASE_ANON_KEY.trim() : "";
  return { url, anonKey };
}

export function isCloudConfigured(env?: Record<string, unknown>): boolean {
  const c = readSupabaseEnv(env);
  return Boolean(c.url && c.anonKey);
}

let clientOverride: SupabaseClient | null | undefined;
let cachedClient: SupabaseClient | null = null;

/** Test hook: inject a mocked client (or null to simulate "not configured"). */
export function __setSupabaseClientForTests(c: SupabaseClient | null | undefined) {
  clientOverride = c;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (clientOverride !== undefined) return clientOverride;
  if (!isCloudConfigured()) return null;
  if (!cachedClient) {
    const { url, anonKey } = readSupabaseEnv();
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return cachedClient;
}

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

// ---------------------------------------------------------------- status

export type SyncState = "local-only" | "offline" | "syncing" | "synced" | "error";

export interface SyncStatus {
  state: SyncState;
  label: string;
  detail?: string;
  at?: string;
}

const statusById = new Map<string, SyncStatus>();
const listeners = new Set<() => void>();

export function statusLabel(state: SyncState): string {
  switch (state) {
    case "synced":
      return "Saved online";
    case "syncing":
      return "Syncing…";
    case "offline":
    case "local-only":
      return "Offline / Local only";
    case "error":
      return "Sync error";
  }
}

function setStatus(id: string, state: SyncState, detail?: string) {
  statusById.set(id, { state, label: statusLabel(state), detail, at: new Date().toISOString() });
  listeners.forEach((l) => l());
}

export function getSyncStatus(id: string): SyncStatus {
  const s = statusById.get(id);
  if (s) {
    // reflect connectivity changes lazily
    if ((s.state === "synced" || s.state === "error") && !isOnline() && getSupabaseClient()) {
      return { ...s, state: "offline", label: statusLabel("offline") };
    }
    return s;
  }
  if (!getSupabaseClient()) return { state: "local-only", label: statusLabel("local-only"), detail: "Online saving is not available right now" };
  if (!isOnline()) return { state: "offline", label: statusLabel("offline") };
  return { state: "syncing", label: statusLabel("syncing"), detail: "Not synced yet" };
}

export function subscribeSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------------------------------------------------------------- payload mapping

export interface CloudPhotoMeta {
  id: string;
  room_id: string;
  room_name: string;
  storage_path: string;
  sha256: string;
  stored_sha256: string | null;
  original_file_name: string;
  original_bytes: number;
  width: number;
  height: number;
  captured_at: string;
  gps_lat: number | null;
  gps_lng: number | null;
  gps_accuracy_m: number | null;
  condition: EvidencePhoto["condition"];
  notes: string | null;
  captured_by: EvidencePhoto["capturedBy"];
}

export interface CloudPushPayload {
  turnover: {
    id: string;
    invite_code: string;
    kind: Turnover["kind"];
    created_by_role: Turnover["createdBy"];
    property_address: string;
    unit: string;
    state_code: string;
    lease_start: string;
    lease_end: string;
    landlord_name: string;
    landlord_email: string;
    tenant_name: string;
    tenant_email: string;
    linked_move_in_id: string | null;
    org_code?: string | null;
    created_at: string;
    updated_at: string;
  };
  rooms: { id: string; name: string; custom: boolean; sort_order: number }[];
  photos: CloudPhotoMeta[];
  signatures: { party: SignerRole; signer_name: string; storage_path: string; sha256: string; signed_at: string }[];
  seal: { report_sha256: string; sealed_at: string } | null;
}

export function photoStoragePath(turnoverId: string, roomId: string, photoId: string): string {
  return `${turnoverId}/${roomId}/${photoId}.jpg`;
}

export function signatureStoragePath(turnoverId: string, role: SignerRole): string {
  return `${turnoverId}/signatures/${role}.png`;
}

/** Map a local Turnover to the JSON payload accepted by the ll_push_turnover RPC. */
export function toCloudPayload(t: Turnover, storedHashes: Record<string, string> = {}): CloudPushPayload {
  return {
    turnover: {
      id: t.id,
      invite_code: t.inviteCode.toUpperCase(),
      kind: t.kind,
      created_by_role: t.createdBy,
      property_address: t.propertyAddress,
      unit: t.unit ?? "",
      state_code: t.stateCode ?? "",
      lease_start: t.leaseStart ?? "",
      lease_end: t.leaseEnd ?? "",
      landlord_name: t.landlordName,
      landlord_email: t.landlordEmail ?? "",
      tenant_name: t.tenantName,
      tenant_email: t.tenantEmail ?? "",
      linked_move_in_id: t.linkedMoveInId,
      org_code: t.orgCode ?? null,
      created_at: t.createdAtUtc,
      updated_at: t.updatedAtUtc,
    },
    rooms: t.rooms.map((r, i) => ({ id: r.id, name: r.name, custom: r.custom, sort_order: i })),
    photos: t.rooms.flatMap((r) =>
      r.photos.map((p) => ({
        id: p.id,
        room_id: r.id,
        room_name: r.name,
        storage_path: photoStoragePath(t.id, r.id, p.id),
        sha256: p.sha256,
        stored_sha256: storedHashes[p.id] ?? null,
        original_file_name: p.originalFileName,
        original_bytes: p.originalBytes,
        width: p.width,
        height: p.height,
        captured_at: p.capturedAtUtc,
        gps_lat: p.gps?.lat ?? null,
        gps_lng: p.gps?.lng ?? null,
        gps_accuracy_m: p.gps?.accuracyM ?? null,
        condition: p.condition,
        notes: p.notes || null,
        captured_by: p.capturedBy,
      })),
    ),
    signatures: t.signatures.map((s) => ({
      party: s.role,
      signer_name: s.signerName,
      storage_path: signatureStoragePath(t.id, s.role),
      sha256: s.sha256,
      signed_at: s.signedAtUtc,
    })),
    seal: t.seal ? { report_sha256: t.seal.reportSha256, sealed_at: t.seal.sealedAtUtc } : null,
  };
}

export interface CloudSnapshot {
  turnover: Record<string, unknown>;
  rooms: { id: string; name: string; custom: boolean; sort_order: number }[];
  photos: (Omit<CloudPhotoMeta, "room_name"> & { room_name?: string })[];
  signatures: { party: SignerRole; signer_name: string; storage_path: string; sha256: string; signed_at: string }[];
  participants?: { role: Role; accepted_at: string }[];
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const dateOnly = (v: unknown) => str(v).slice(0, 10);
const iso = (v: unknown) => {
  const s = str(v);
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? d.toISOString() : s;
};

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(bin)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64 = ""] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? "application/octet-stream";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export class IntegrityError extends Error {}

/**
 * Map a cloud snapshot back to a local Turnover, downloading each photo/signature.
 * Verifies stored-object hashes and signature hashes; throws IntegrityError on mismatch.
 */
export async function fromCloudSnapshot(
  snap: CloudSnapshot,
  download: (path: string) => Promise<Blob>,
  localHint?: Turnover,
): Promise<Turnover> {
  const m = snap.turnover;
  const rooms: Room[] = [...(snap.rooms ?? [])]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((r) => ({ id: r.id, name: r.name, custom: Boolean(r.custom), photos: [] }));
  const byId = new Map(rooms.map((r) => [r.id, r]));

  for (const p of snap.photos ?? []) {
    if (p.storage_path) markUploadedPath(p.storage_path);
    const room = byId.get(p.room_id);
    if (!room) continue;
    const localPhoto = localHint?.rooms.flatMap((r) => r.photos).find((x) => x.id === p.id);
    let dataUrl: string;
    let width = p.width ?? 0;
    let height = p.height ?? 0;
    if (localPhoto) {
      // already on this device: reuse local bytes (they were hashed at capture)
      dataUrl = localPhoto.dataUrl;
      width = localPhoto.width;
      height = localPhoto.height;
    } else {
      const blob = await download(p.storage_path);
      if (p.stored_sha256) {
        const got = await sha256Blob(blob);
        if (got !== p.stored_sha256) throw new IntegrityError(`Photo ${p.id} failed its integrity check`);
      }
      dataUrl = await blobToDataUrl(blob.type ? blob : new Blob([blob], { type: "image/jpeg" }));
      if (!dataUrl.startsWith("data:image/")) dataUrl = dataUrl.replace(/^data:[^;,]*/, "data:image/jpeg");
    }
    const photo: EvidencePhoto = {
      id: p.id,
      dataUrl,
      width,
      height,
      sha256: p.sha256,
      originalFileName: p.original_file_name ?? "capture.jpg",
      originalBytes: Number(p.original_bytes ?? 0),
      capturedAtUtc: iso(p.captured_at),
      gps:
        p.gps_lat != null && p.gps_lng != null
          ? { lat: Number(p.gps_lat), lng: Number(p.gps_lng), accuracyM: Math.round(Number(p.gps_accuracy_m ?? 0)) }
          : null,
      condition: p.condition,
      notes: p.notes ?? "",
      capturedBy: p.captured_by === "landlord" ? "landlord" : "tenant",
    };
    room.photos.push(photo);
  }

  const signatures: SignatureRecord[] = [];
  for (const s of snap.signatures ?? []) {
    if (s.storage_path) markUploadedPath(s.storage_path);
    const role: SignerRole = s.party === "landlord" ? "landlord" : "tenant";
    const localSig = localHint?.signatures.find((x) => x.role === role && x.sha256 === s.sha256);
    let dataUrl: string;
    if (localSig) dataUrl = localSig.dataUrl;
    else {
      const blob = await download(s.storage_path);
      dataUrl = await blobToDataUrl(blob.type ? blob : new Blob([blob], { type: "image/png" }));
      if (!dataUrl.startsWith("data:image/")) dataUrl = dataUrl.replace(/^data:[^;,]*/, "data:image/png");
      const got = await sha256DataUrl(dataUrl);
      if (got !== s.sha256) throw new IntegrityError(`${role} signature failed its integrity check`);
    }
    signatures.push({ role, signerName: s.signer_name, dataUrl, signedAtUtc: iso(s.signed_at), sha256: s.sha256 });
  }

  const sealedAt = m.sealed_at ? iso(m.sealed_at) : null;
  const reportSha = m.report_sha256 ? str(m.report_sha256) : null;
  const t: Turnover = {
    id: str(m.id),
    inviteCode: str(m.invite_code).toUpperCase(),
    kind: m.kind === "move-out" ? "move-out" : "move-in",
    createdBy: m.created_by_role === "tenant" ? "tenant" : "landlord",
    propertyAddress: str(m.property_address),
    unit: str(m.unit),
    stateCode: str(m.state_code).trim(),
    leaseStart: m.lease_start ? dateOnly(m.lease_start) : "",
    leaseEnd: m.lease_end ? dateOnly(m.lease_end) : "",
    landlordName: str(m.landlord_name),
    landlordEmail: str(m.landlord_email),
    tenantName: str(m.tenant_name),
    tenantEmail: str(m.tenant_email),
    linkedMoveInId: m.linked_move_in_id ? str(m.linked_move_in_id) : null,
    orgCode: m.org_code ? str(m.org_code).toUpperCase() : localHint?.orgCode ?? null,
    participants: (snap.participants ?? []).map((pt): ParticipantRecord => ({
      role: pt.role === "tenant" ? "tenant" : "landlord",
      acceptedAtUtc: iso(pt.accepted_at),
    })),
    ...(localHint?.joinedViaInvite ? { joinedViaInvite: true } : {}),
    archivedUntilUtc: m.archived_until ? iso(m.archived_until) : localHint?.archivedUntilUtc ?? null,
    paidPlan:
      m.paid_plan === "turnover" || m.paid_plan === "lease" || m.paid_plan === "portfolio"
        ? m.paid_plan
        : localHint?.paidPlan ?? null,
    paidVerifiedAtUtc: m.paid_verified_at ? iso(m.paid_verified_at) : localHint?.paidVerifiedAtUtc ?? null,
    rooms,
    signatures,
    seal: sealedAt && reportSha ? { reportSha256: reportSha, sealedAtUtc: sealedAt } : null,
    createdAtUtc: iso(m.created_at),
    updatedAtUtc: iso(m.client_updated_at ?? m.updated_at),
  };

  if (m.org_code && typeof m.org_free_remaining === "number") {
    updatePilotRemaining(str(m.org_code), Number(m.org_free_remaining));
  }

  if (t.seal && !(await verifyReportSeal(t))) {
    throw new IntegrityError("The online copy's fingerprint does not match — it may have been altered");
  }
  return t;
}

/**
 * Merge a pulled cloud copy into the local copy without weakening tamper evidence.
 * - local sealed  -> local wins, unchanged (sealed reports are read-only)
 * - cloud sealed  -> cloud wins (already seal-verified in fromCloudSnapshot)
 * - otherwise     -> union of rooms/photos, first signature per role, newer metadata
 */
export function mergeTurnovers(local: Turnover | undefined, cloud: Turnover): Turnover {
  if (!local) return cloud;
  const mergedParticipants = mergeParticipants(local.participants, cloud.participants);
  const bestArchivedUntil = pickLaterIso(local.archivedUntilUtc, cloud.archivedUntilUtc);
  const bestPaidPlan = cloud.paidPlan ?? local.paidPlan ?? null;
  const bestPaidAt = cloud.paidVerifiedAtUtc ?? local.paidVerifiedAtUtc ?? null;
  if (local.seal) {
    const changed =
      mergedParticipants.length !== (local.participants?.length ?? 0) ||
      bestArchivedUntil !== (local.archivedUntilUtc ?? null) ||
      bestPaidPlan !== (local.paidPlan ?? null);
    return changed
      ? {
          ...local,
          participants: mergedParticipants,
          archivedUntilUtc: bestArchivedUntil,
          paidPlan: bestPaidPlan,
          paidVerifiedAtUtc: bestPaidAt,
        }
      : local;
  }
  if (cloud.seal) {
    return {
      ...cloud,
      participants: mergedParticipants,
      ...(local.joinedViaInvite || cloud.joinedViaInvite ? { joinedViaInvite: true } : {}),
    };
  }

  const newer = cloud.updatedAtUtc > local.updatedAtUtc ? cloud : local;
  const older = newer === cloud ? local : cloud;
  const rooms: Room[] = newer.rooms.map((r) => ({ ...r, photos: [...r.photos] }));
  for (const r of older.rooms) {
    const match = rooms.find((x) => x.id === r.id) ?? rooms.find((x) => x.name.toLowerCase() === r.name.toLowerCase());
    if (!match) {
      rooms.push({ ...r, photos: [...r.photos] });
      continue;
    }
    for (const p of r.photos) if (!match.photos.some((x) => x.id === p.id)) match.photos.push(p);
  }
  for (const r of rooms) r.photos.sort((a, b) => a.capturedAtUtc.localeCompare(b.capturedAtUtc));

  const signatures: SignatureRecord[] = [];
  for (const role of ["tenant", "landlord"] as SignerRole[]) {
    const cands = [...local.signatures, ...cloud.signatures].filter((s) => s.role === role);
    cands.sort((a, b) => a.signedAtUtc.localeCompare(b.signedAtUtc));
    if (cands[0]) signatures.push(cands[0]);
  }

  return {
    ...newer,
    id: local.id,
    linkedMoveInId: newer.linkedMoveInId ?? older.linkedMoveInId,
    orgCode: newer.orgCode ?? older.orgCode ?? null,
    participants: mergedParticipants,
    ...(local.joinedViaInvite || cloud.joinedViaInvite ? { joinedViaInvite: true } : {}),
    archivedUntilUtc: bestArchivedUntil,
    paidPlan: bestPaidPlan,
    paidVerifiedAtUtc: bestPaidAt,
    rooms,
    signatures,
    seal: null,
    createdAtUtc: local.createdAtUtc < cloud.createdAtUtc ? local.createdAtUtc : cloud.createdAtUtc,
  };
}

function pickLaterIso(a?: string | null, b?: string | null): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}

function mergeParticipants(a?: ParticipantRecord[], b?: ParticipantRecord[]): ParticipantRecord[] {
  const byRole = new Map<Role, ParticipantRecord>();
  for (const p of [...(a ?? []), ...(b ?? [])]) {
    const prev = byRole.get(p.role);
    if (!prev || p.acceptedAtUtc < prev.acceptedAtUtc) byRole.set(p.role, p);
  }
  return [...byRole.values()].sort((x, y) => x.acceptedAtUtc.localeCompare(y.acceptedAtUtc));
}

// ---------------------------------------------------------------- uploaded path cache
// Storage objects are write-once (UPDATE is denied by RLS), so re-uploading an existing
// path returns 409 / Duplicate / KeyAlreadyExists. Track uploaded paths locally and seed
// from cloud snapshots so repeated syncs skip already-uploaded photos and signatures.

const UPLOADED_PATHS_KEY = "leaselens.uploaded_paths";
const MAX_UPLOADED_PATHS = 2000;
let uploadedPathsCache: Set<string> | null = null;

function loadUploadedPaths(): Set<string> {
  if (uploadedPathsCache) return uploadedPathsCache;
  const set = new Set<string>();
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(UPLOADED_PATHS_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const item of arr) if (typeof item === "string" && item) set.add(item);
        }
      }
    }
  } catch {
    /* ignore */
  }
  uploadedPathsCache = set;
  return set;
}

function persistUploadedPaths(set: Set<string>) {
  try {
    if (typeof localStorage !== "undefined") {
      const arr = [...set];
      const trimmed = arr.length > MAX_UPLOADED_PATHS ? arr.slice(arr.length - MAX_UPLOADED_PATHS) : arr;
      localStorage.setItem(UPLOADED_PATHS_KEY, JSON.stringify(trimmed));
    }
  } catch {
    /* ignore */
  }
}

export function hasUploadedPath(path: string): boolean {
  return loadUploadedPaths().has(path);
}

export function markUploadedPath(path: string): void {
  if (!path) return;
  const set = loadUploadedPaths();
  if (set.has(path)) return;
  set.add(path);
  persistUploadedPaths(set);
}

export function __resetUploadedPathsForTests(): void {
  uploadedPathsCache = new Set<string>();
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(UPLOADED_PATHS_KEY);
  } catch {
    /* ignore */
  }
}

export function isDuplicateStorageResponse(status: number, bodyText: string): boolean {
  return status === 409 || /duplicate|keyalreadyexists|already\s+exists|"409"/i.test(bodyText);
}

// ---------------------------------------------------------------- transport helpers
// Storage REST is called directly so each request can carry the invite-code header
// that the storage RLS policies check (x-ll-invite).

export interface StorageTransport {
  upload(path: string, blob: Blob, invite: string, contentType: string): Promise<void>;
  download(path: string, invite: string): Promise<Blob>;
}

let transportOverride: StorageTransport | null = null;
export function __setStorageTransportForTests(t: StorageTransport | null) {
  transportOverride = t;
}

function storageBase(): { url: string; key: string } {
  const { url, anonKey } = readSupabaseEnv();
  return { url: url.replace(/\/+$/, ""), key: anonKey };
}

const fetchTransport: StorageTransport = {
  async upload(path, blob, invite, contentType) {
    const { url, key } = storageBase();
    if (!url) return; // mocked client without env: skip network upload
    const res = await fetch(`${url}/storage/v1/object/${EVIDENCE_BUCKET}/${path}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": contentType,
        "x-upsert": "false",
        [INVITE_HEADER]: invite,
      },
      body: blob,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (isDuplicateStorageResponse(res.status, text)) {
        markUploadedPath(path);
        return; // already uploaded (write-once bucket)
      }
      throw new Error(`Upload failed (${res.status}) ${text}`.trim());
    }
    markUploadedPath(path);
  },
  async download(path, invite) {
    const { url, key } = storageBase();
    if (!url) throw new Error("Online saving is not available right now");
    // Supabase's Smart CDN caches successful downloads by URL and ignores custom request
    // headers in its cache key, so a cached copy could otherwise be served to a later
    // request that lacks the matching invite header. A fresh random query parameter per
    // request gives every download its own cache key, so the Storage RLS policy (which
    // checks the x-ll-invite header) is always evaluated by the origin.
    const cacheBuster = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    const res = await fetch(
      `${url}/storage/v1/object/authenticated/${EVIDENCE_BUCKET}/${path}?llcb=${cacheBuster}`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}`, [INVITE_HEADER]: invite },
        cache: "no-store",
      },
    );
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${path}`);
    return await res.blob();
  },
};

function transport(): StorageTransport {
  return transportOverride ?? fetchTransport;
}

async function uploadDataUrl(path: string, dataUrl: string, invite: string, contentType: string): Promise<Blob | null> {
  if (hasUploadedPath(path)) return null;
  const blob = dataUrlToBlob(dataUrl);
  try {
    await transport().upload(path, blob, invite, contentType);
    markUploadedPath(path);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (isDuplicateStorageResponse(0, msg) || /\b409\b/.test(msg)) {
      markUploadedPath(path);
      return blob;
    }
    // Sealed turnovers reject new uploads. If the object is already stored, that's fine;
    // otherwise surface the error.
    try {
      await transport().download(path, invite);
      markUploadedPath(path);
    } catch {
      throw e;
    }
  }
  return blob;
}

// ---------------------------------------------------------------- public API

export interface SyncResult {
  status: SyncStatus;
  turnover?: Turnover;
}

const inFlight = new Map<string, Promise<SyncResult>>();

/** Push local changes, then pull + merge the cloud copy. Never throws; never touches local data on failure. */
export function syncTurnover(id: string): Promise<SyncResult> {
  const running = inFlight.get(id);
  if (running) return running;
  const p = doSync(id).finally(() => inFlight.delete(id));
  inFlight.set(id, p);
  return p;
}

async function doSync(id: string): Promise<SyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    setStatus(id, "local-only", "Online saving is not available right now");
    return { status: getSyncStatus(id), turnover: await getTurnover(id) };
  }
  if (!isOnline()) {
    setStatus(id, "offline");
    return { status: getSyncStatus(id), turnover: await getTurnover(id) };
  }
  const local = await getTurnover(id);
  if (!local) {
    setStatus(id, "error", "Inspection not found on this device");
    return { status: getSyncStatus(id) };
  }
  setStatus(id, "syncing");
  try {
    const invite = local.inviteCode.toUpperCase();

    // 1. Make sure the turnover row exists before uploading objects (Storage policies check it).
    const metaOnly = toCloudPayload({ ...local, rooms: local.rooms.map((r) => ({ ...r, photos: [] })), signatures: [], seal: null });
    const first = await client.rpc("ll_push_turnover", { p_invite: invite, p_payload: metaOnly });
    if (first.error) throw new Error(first.error.message);

    // Seed uploaded-path cache from the cloud snapshot returned by step 1 so we never re-upload existing objects.
    const existingSnap = first.data as CloudSnapshot | null;
    for (const cp of existingSnap?.photos ?? []) if (cp.storage_path) markUploadedPath(cp.storage_path);
    for (const cs of existingSnap?.signatures ?? []) if (cs.storage_path) markUploadedPath(cs.storage_path);

    // 2. Upload only new photos + signatures (already-uploaded objects are skipped).
    const storedHashes: Record<string, string> = {};
    for (const room of local.rooms) {
      for (const p of room.photos) {
        const blob = await uploadDataUrl(photoStoragePath(id, room.id, p.id), p.dataUrl, invite, "image/jpeg");
        if (blob) storedHashes[p.id] = await sha256Blob(blob);
      }
    }
    for (const s of local.signatures) {
      await uploadDataUrl(signatureStoragePath(id, s.role), s.dataUrl, invite, "image/png");
    }

    // 3. Push full metadata (children merged server-side; seal applied last if both signed).
    const pushed = await client.rpc("ll_push_turnover", { p_invite: invite, p_payload: toCloudPayload(local, storedHashes) });
    if (pushed.error) throw new Error(pushed.error.message);

    // 4. Pull the merged snapshot and merge into local.
    const snap = pushed.data as CloudSnapshot | null;
    let merged = local;
    if (snap?.turnover) {
      const cloud = await fromCloudSnapshot(snap, (path) => transport().download(path, invite), local);
      const current = (await getTurnover(id)) ?? local;
      merged = mergeTurnovers(current, cloud);
      if (JSON.stringify(merged) !== JSON.stringify(current)) {
        await saveTurnover(merged, { touch: false });
      }
    }
    setStatus(id, "synced");
    return { status: getSyncStatus(id), turnover: merged };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("ORG_PILOT_EXHAUSTED") && local.orgCode) {
      updatePilotRemaining(local.orgCode, 0);
    }
    setStatus(id, isOnline() ? "error" : "offline", msg);
    return { status: getSyncStatus(id), turnover: await getTurnover(id) };
  }
}

export type PullOutcome =
  | { kind: "found"; turnover: Turnover }
  | { kind: "not-found" }
  | { kind: "unavailable"; reason: string }
  | { kind: "error"; reason: string };

async function pullSnapshot(snap: CloudSnapshot | null): Promise<PullOutcome> {
  if (!snap?.turnover) return { kind: "not-found" };
  const invite = str(snap.turnover.invite_code).toUpperCase();
  const id = str(snap.turnover.id);
  const local = await getTurnover(id);
  const cloud = await fromCloudSnapshot(snap, (path) => transport().download(path, invite), local);
  const merged = mergeTurnovers(local, cloud);
  await saveTurnover(merged, { touch: false });
  setStatus(id, "synced");
  return { kind: "found", turnover: merged };
}

/** Pull a full turnover (photos + signatures) from the cloud by invite code, e.g. from ?invite=CODE. */
/** Accept an invite in the cloud (records participant acceptance) and pull the merged turnover. */
export async function acceptInviteInCloud(invite: string, role?: Role): Promise<PullOutcome> {
  const client = getSupabaseClient();
  if (!client) return { kind: "unavailable", reason: "Online saving is not available right now" };
  if (!isOnline()) return { kind: "unavailable", reason: "Offline" };
  const code = invite.trim().toUpperCase();
  if (!code) return { kind: "not-found" };
  try {
    const { data, error } = await client.rpc("ll_accept_invite", {
      p_invite: code,
      p_role: role ?? null,
    });
    if (error) return { kind: "error", reason: error.message };
    const outcome = await pullSnapshot(data as CloudSnapshot | null);
    if (outcome.kind === "found") {
      const marked: Turnover = { ...outcome.turnover, joinedViaInvite: true };
      await saveTurnover(marked, { touch: false });
      return { kind: "found", turnover: marked };
    }
    return outcome;
  } catch (e) {
    return { kind: "error", reason: e instanceof Error ? e.message : String(e) };
  }
}

export async function pullTurnoverByInvite(code: string): Promise<PullOutcome> {
  const client = getSupabaseClient();
  if (!client) return { kind: "unavailable", reason: "Online saving is not available right now" };
  if (!isOnline()) return { kind: "unavailable", reason: "Offline" };
  try {
    const { data, error } = await client.rpc("ll_pull_by_invite", { p_invite: code.trim().toUpperCase() });
    if (error) return { kind: "error", reason: error.message };
    return await pullSnapshot(data as CloudSnapshot | null);
  } catch (e) {
    return { kind: "error", reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Pull a full turnover from the cloud by turnover id + invite code. */
export async function pullTurnoverById(id: string, invite: string): Promise<PullOutcome> {
  const client = getSupabaseClient();
  if (!client) return { kind: "unavailable", reason: "Online saving is not available right now" };
  if (!isOnline()) return { kind: "unavailable", reason: "Offline" };
  try {
    const { data, error } = await client.rpc("ll_pull_turnover", { p_id: id, p_invite: invite.trim().toUpperCase() });
    if (error) return { kind: "error", reason: error.message };
    return await pullSnapshot(data as CloudSnapshot | null);
  } catch (e) {
    return { kind: "error", reason: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------- background scheduling

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Debounced background sync after a local save. Never throws. */
export function scheduleSync(id: string, delayMs = 800) {
  if (!getSupabaseClient()) return;
  const prev = timers.get(id);
  if (prev) clearTimeout(prev);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      void syncTurnover(id);
    }, delayMs),
  );
}

/** Sync every locally stored turnover (used on reconnect / app start). */
export async function syncAllLocal(): Promise<void> {
  if (!getSupabaseClient() || !isOnline()) return;
  for (const t of await listTurnovers()) await syncTurnover(t.id);
}

let started = false;
export function startSyncEngine() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => void syncAllLocal());
  window.addEventListener("offline", () => {
    for (const t of statusById.keys()) setStatus(t, "offline");
  });
  if (getSupabaseClient()) void syncAllLocal();
}

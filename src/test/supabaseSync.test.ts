import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Turnover } from "../types";
import {
  __setStorageTransportForTests,
  __setSupabaseClientForTests,
  fromCloudSnapshot,
  getSyncStatus,
  isCloudConfigured,
  mergeTurnovers,
  pullTurnoverByInvite,
  syncTurnover,
  toCloudPayload,
  type CloudSnapshot,
  type StorageTransport,
} from "../lib/supabaseSync";
import { getTurnover, saveTurnover } from "../lib/storage";
import { computeReportSeal } from "../lib/seal";
import { sha256Blob, sha256DataUrl, sha256Text } from "../lib/hash";

const JPEG = "data:image/jpeg;base64," + btoa("fake-jpeg-bytes");
const PNG = "data:image/png;base64," + btoa("fake-png-bytes");

async function makeTurnover(id = "11111111-1111-4111-8111-111111111111"): Promise<Turnover> {
  return {
    id,
    inviteCode: "ABCD2345",
    kind: "move-in",
    createdBy: "landlord",
    propertyAddress: "100 Example Ave",
    unit: "2A",
    stateCode: "TX",
    leaseStart: "2026-01-01",
    leaseEnd: "2026-12-31",
    landlordName: "Acme PMC",
    landlordEmail: "pm@example.com",
    tenantName: "Riley Tenant",
    tenantEmail: "",
    linkedMoveInId: null,
    rooms: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Kitchen",
        custom: false,
        photos: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            dataUrl: JPEG,
            width: 640,
            height: 480,
            sha256: await sha256Text("original-file"),
            originalFileName: "k.jpg",
            originalBytes: 1234,
            capturedAtUtc: "2026-01-01T15:00:00.000Z",
            gps: { lat: 30.2672, lng: -97.7431, accuracyM: 8 },
            condition: "Pre-existing Wear",
            notes: "scuff",
            capturedBy: "tenant",
          },
        ],
      },
    ],
    signatures: [],
    seal: null,
    createdAtUtc: "2026-01-01T14:00:00.000Z",
    updatedAtUtc: "2026-01-01T15:00:00.000Z",
  };
}

/** In-memory fake cloud: stores snapshots + objects, mimicking the SQL merge rules. */
function fakeCloud() {
  const objects = new Map<string, Blob>();
  const snapshots = new Map<string, CloudSnapshot>(); // by invite
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "ll_push_turnover") {
        const p = args.p_payload as ReturnType<typeof toCloudPayload>;
        const invite = String(args.p_invite);
        const prev = snapshots.get(invite);
        const photos = [...(prev?.photos ?? [])];
        for (const ph of p.photos) if (!photos.some((x) => x.id === ph.id)) photos.push(ph);
        const sigs = [...(prev?.signatures ?? [])];
        for (const s of p.signatures) if (!sigs.some((x) => x.party === s.party)) sigs.push(s);
        const sealed = prev?.turnover.sealed_at
          ? { sealed_at: prev.turnover.sealed_at, report_sha256: prev.turnover.report_sha256 }
          : p.seal && sigs.length === 2
            ? p.seal
            : { sealed_at: null, report_sha256: null };
        const snap: CloudSnapshot = {
          turnover: {
            id: p.turnover.id,
            invite_code: invite,
            kind: p.turnover.kind,
            created_by_role: p.turnover.created_by_role,
            property_address: p.turnover.property_address,
            unit: p.turnover.unit,
            state_code: p.turnover.state_code,
            lease_start: p.turnover.lease_start || null,
            lease_end: p.turnover.lease_end || null,
            landlord_name: p.turnover.landlord_name,
            landlord_email: p.turnover.landlord_email,
            tenant_name: p.turnover.tenant_name,
            tenant_email: p.turnover.tenant_email,
            linked_move_in_id: p.turnover.linked_move_in_id,
            created_at: p.turnover.created_at,
            updated_at: p.turnover.updated_at,
            client_updated_at: p.turnover.updated_at,
            ...sealed,
          },
          rooms: p.rooms,
          photos,
          signatures: sigs,
        };
        snapshots.set(invite, snap);
        return { data: snap, error: null };
      }
      if (fn === "ll_pull_by_invite") {
        return { data: snapshots.get(String(args.p_invite)) ?? null, error: null };
      }
      if (fn === "ll_pull_turnover") {
        const s = snapshots.get(String(args.p_invite));
        return { data: s && s.turnover.id === args.p_id ? s : null, error: null };
      }
      return { data: null, error: { message: "unknown rpc" } };
    }),
  } as unknown as SupabaseClient;
  const transport: StorageTransport = {
    upload: async (path, blob) => {
      if (!objects.has(path)) objects.set(path, blob);
    },
    download: async (path) => {
      const b = objects.get(path);
      if (!b) throw new Error("not found " + path);
      return b;
    },
  };
  return { client, transport, objects, snapshots, calls };
}

beforeEach(() => {
  __setSupabaseClientForTests(undefined);
  __setStorageTransportForTests(null);
});
afterEach(() => {
  __setSupabaseClientForTests(undefined);
  __setStorageTransportForTests(null);
  vi.unstubAllEnvs();
});

describe("Supabase config detection / local-only fallback", () => {
  it("is not configured when env vars are missing or blank", () => {
    expect(isCloudConfigured({})).toBe(false);
    expect(isCloudConfigured({ VITE_SUPABASE_URL: "https://x.supabase.co" })).toBe(false);
    expect(isCloudConfigured({ VITE_SUPABASE_URL: " ", VITE_SUPABASE_ANON_KEY: "k" })).toBe(false);
    expect(isCloudConfigured({ VITE_SUPABASE_URL: "https://x.supabase.co", VITE_SUPABASE_ANON_KEY: "k" })).toBe(true);
  });

  it("falls back to local-only without throwing when unconfigured", async () => {
    __setSupabaseClientForTests(null);
    const t = await makeTurnover("44444444-4444-4444-8444-444444444444");
    await saveTurnover(t);
    const res = await syncTurnover(t.id);
    expect(res.status.state).toBe("local-only");
    expect(res.status.label).toBe("Offline / Local only");
    expect((await getTurnover(t.id))?.propertyAddress).toBe("100 Example Ave");
    const pull = await pullTurnoverByInvite("ABCD2345");
    expect(pull.kind).toBe("unavailable");
    expect(getSyncStatus(t.id).label).toBe("Offline / Local only");
  });
});

describe("payload mapping", () => {
  it("maps a turnover to the ll_push_turnover payload with storage paths and hashes", async () => {
    const t = await makeTurnover();
    const stored = await sha256Blob(new Blob(["fake-jpeg-bytes"]));
    const p = toCloudPayload(t, { [t.rooms[0].photos[0].id]: stored });
    expect(p.turnover).toMatchObject({ id: t.id, invite_code: "ABCD2345", property_address: "100 Example Ave", state_code: "TX" });
    expect(p.rooms).toEqual([{ id: t.rooms[0].id, name: "Kitchen", custom: false, sort_order: 0 }]);
    expect(p.photos[0]).toMatchObject({
      room_id: t.rooms[0].id,
      room_name: "Kitchen",
      storage_path: `${t.id}/${t.rooms[0].id}/${t.rooms[0].photos[0].id}.jpg`,
      sha256: t.rooms[0].photos[0].sha256,
      stored_sha256: stored,
      gps_lat: 30.2672,
      condition: "Pre-existing Wear",
      notes: "scuff",
    });
    expect(p.seal).toBeNull();
  });

  it("round-trips a snapshot back into a Turnover and verifies stored hashes", async () => {
    const t = await makeTurnover();
    t.signatures = [
      { role: "tenant", signerName: "Riley", dataUrl: PNG, signedAtUtc: "2026-01-02T10:00:00.000Z", sha256: await sha256DataUrl(PNG) },
    ];
    const stored = await sha256Blob(new Blob(["fake-jpeg-bytes"]));
    const payload = toCloudPayload(t, { [t.rooms[0].photos[0].id]: stored });
    const snap: CloudSnapshot = {
      turnover: { ...payload.turnover, sealed_at: null, report_sha256: null },
      rooms: payload.rooms,
      photos: payload.photos,
      signatures: payload.signatures,
    };
    const objects = new Map<string, Blob>([
      [payload.photos[0].storage_path, new Blob(["fake-jpeg-bytes"], { type: "image/jpeg" })],
      [payload.signatures[0].storage_path, new Blob(["fake-png-bytes"], { type: "image/png" })],
    ]);
    const back = await fromCloudSnapshot(snap, async (path) => objects.get(path)!);
    expect(back.id).toBe(t.id);
    expect(back.rooms[0].photos[0].sha256).toBe(t.rooms[0].photos[0].sha256);
    expect(back.rooms[0].photos[0].gps).toEqual({ lat: 30.2672, lng: -97.7431, accuracyM: 8 });
    expect(back.signatures[0].sha256).toBe(t.signatures[0].sha256);
    expect(back.leaseStart).toBe("2026-01-01");

    // tampered stored object is rejected
    objects.set(payload.photos[0].storage_path, new Blob(["tampered"], { type: "image/jpeg" }));
    await expect(fromCloudSnapshot(snap, async (path) => objects.get(path)!)).rejects.toThrow(/integrity/);
  });
});

describe("sync + invite-code cloud pull (mocked client)", () => {
  it("pushes a turnover and lets a second phone pull it by invite code with photos", async () => {
    const cloud = fakeCloud();
    __setSupabaseClientForTests(cloud.client);
    __setStorageTransportForTests(cloud.transport);

    const landlordCopy = await makeTurnover("55555555-5555-4555-8555-555555555555");
    await saveTurnover(landlordCopy);
    const res = await syncTurnover(landlordCopy.id);
    expect(res.status.state).toBe("synced");
    expect(res.status.label).toBe("Synced to cloud");
    expect(cloud.calls.map((c) => c.fn)).toEqual(["ll_push_turnover", "ll_push_turnover"]);
    expect(cloud.objects.size).toBe(1);

    // second phone: nothing local yet
    const pulled = await pullTurnoverByInvite("abcd2345");
    expect(pulled.kind).toBe("found");
    if (pulled.kind === "found") {
      expect(pulled.turnover.id).toBe(landlordCopy.id);
      expect(pulled.turnover.rooms[0].photos).toHaveLength(1);
      expect(pulled.turnover.rooms[0].photos[0].dataUrl.startsWith("data:image/")).toBe(true);
      expect(pulled.turnover.rooms[0].photos[0].sha256).toBe(landlordCopy.rooms[0].photos[0].sha256);
    }
    expect(cloud.calls.at(-1)).toMatchObject({ fn: "ll_pull_by_invite", args: { p_invite: "ABCD2345" } });

    const missing = await pullTurnoverByInvite("ZZZZ9999");
    expect(missing.kind).toBe("not-found");
  });

  it("merges the other party's photos and keeps a sealed local report read-only", async () => {
    const cloud = fakeCloud();
    __setSupabaseClientForTests(cloud.client);
    __setStorageTransportForTests(cloud.transport);
    const a = await makeTurnover("66666666-6666-4666-8666-666666666666");
    await saveTurnover(a);
    await syncTurnover(a.id);

    // tenant adds a photo on their phone and pushes
    const b = structuredClone(a);
    b.rooms[0].photos.push({ ...a.rooms[0].photos[0], id: "77777777-7777-4777-8777-777777777777", capturedBy: "landlord" });
    await saveTurnover(b);
    await syncTurnover(b.id);
    expect((await getTurnover(a.id))?.rooms[0].photos).toHaveLength(2);

    // seal it
    const sealed = (await getTurnover(a.id))!;
    sealed.signatures = [
      { role: "tenant", signerName: "R", dataUrl: PNG, signedAtUtc: "2026-01-02T10:00:00.000Z", sha256: await sha256DataUrl(PNG) },
      { role: "landlord", signerName: "A", dataUrl: PNG, signedAtUtc: "2026-01-02T10:01:00.000Z", sha256: await sha256DataUrl(PNG) },
    ];
    sealed.seal = await computeReportSeal(sealed, "2026-01-02T10:05:00.000Z");
    const merged = mergeTurnovers(sealed, { ...a, propertyAddress: "changed" });
    expect(merged).toBe(sealed);
    expect(merged.propertyAddress).toBe("100 Example Ave");
  });

  it("reports a sync error (keeping local data) when the cloud rejects the push", async () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: { message: "Invite code mismatch" } })) } as unknown as SupabaseClient;
    __setSupabaseClientForTests(client);
    __setStorageTransportForTests({ upload: async () => {}, download: async () => new Blob() });
    const t = await makeTurnover("88888888-8888-4888-8888-888888888888");
    await saveTurnover(t);
    const res = await syncTurnover(t.id);
    expect(res.status.state).toBe("error");
    expect(res.status.detail).toContain("Invite code mismatch");
    expect((await getTurnover(t.id))?.rooms[0].photos).toHaveLength(1);
  });
});

describe("storage upload deduplication & duplicate handling", () => {
  it("skips already-uploaded photos on subsequent syncs and treats Duplicate/KeyAlreadyExists as success", async () => {
    const {
      __resetUploadedPathsForTests,
      isDuplicateStorageResponse,
      photoStoragePath,
    } = await import("../lib/supabaseSync");
    __resetUploadedPathsForTests();

    expect(isDuplicateStorageResponse(409, "")).toBe(true);
    expect(isDuplicateStorageResponse(400, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}')).toBe(true);
    expect(isDuplicateStorageResponse(400, "KeyAlreadyExists")).toBe(true);
    expect(isDuplicateStorageResponse(500, "Internal server error")).toBe(false);

    const t = await makeTurnover("99999999-9999-4999-8999-999999999999");
    await saveTurnover(t);

    const uploadedPaths: string[] = [];
    const client = {
      rpc: vi.fn(async (_fn: string, args: { p_payload?: { turnover: Record<string, unknown>; rooms: unknown[]; photos: unknown[]; signatures: unknown[] } }) => ({
        data: {
          turnover: args.p_payload?.turnover ?? {},
          rooms: args.p_payload?.rooms ?? [],
          photos: args.p_payload?.photos ?? [],
          signatures: args.p_payload?.signatures ?? [],
        },
        error: null,
      })),
    } as unknown as SupabaseClient;

    __setSupabaseClientForTests(client);
    __setStorageTransportForTests({
      upload: async (path) => {
        uploadedPaths.push(path);
      },
      download: async () => new Blob(),
    });

    // First sync uploads the photo once
    const firstRes = await syncTurnover(t.id);
    expect(firstRes.status.state).toBe("synced");
    expect(uploadedPaths).toEqual([photoStoragePath(t.id, t.rooms[0].id, t.rooms[0].photos[0].id)]);

    // Second sync skips the already-uploaded photo completely (0 new uploads)
    const secondRes = await syncTurnover(t.id);
    expect(secondRes.status.state).toBe("synced");
    expect(uploadedPaths).toHaveLength(1);

    // Even if cache is cleared and Storage returns Duplicate / KeyAlreadyExists, it succeeds cleanly
    __resetUploadedPathsForTests();
    __setStorageTransportForTests({
      upload: async () => {
        throw new Error('Upload failed (400) {"statusCode":"409","error":"Duplicate","message":"KeyAlreadyExists"}');
      },
      download: async () => {
        throw new Error("should not need download fallback on Duplicate");
      },
    });
    const dupRes = await syncTurnover(t.id);
    expect(dupRes.status.state).toBe("synced");
  });
});

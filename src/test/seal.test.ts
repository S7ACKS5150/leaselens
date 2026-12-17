import { describe, expect, it } from "vitest";
import type { Turnover } from "../types";
import { buildReportPayload, computeReportSeal, hasBothSignatures, verifyReportSeal } from "../lib/seal";
import { isSha256Hex, sha256Text } from "../lib/hash";
import { canonicalStringify } from "../lib/canonical";

async function fixture(): Promise<Turnover> {
  return {
    id: "t-1",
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
    tenantEmail: "riley@example.com",
    linkedMoveInId: null,
    rooms: [
      {
        id: "r1",
        name: "Kitchen",
        custom: false,
        photos: [
          {
            id: "p1",
            dataUrl: "data:image/jpeg;base64,/9j/",
            width: 10,
            height: 10,
            sha256: await sha256Text("photo-1"),
            originalFileName: "a.jpg",
            originalBytes: 100,
            capturedAtUtc: "2026-01-01T15:00:00.000Z",
            gps: { lat: 30.2672, lng: -97.7431, accuracyM: 8 },
            condition: "Good",
            notes: "",
            capturedBy: "tenant",
          },
        ],
      },
    ],
    signatures: [
      { role: "tenant", signerName: "Riley Tenant", dataUrl: "data:image/png;base64,iVBOR", signedAtUtc: "2026-01-01T16:00:00.000Z", sha256: await sha256Text("sig-tenant") },
      { role: "landlord", signerName: "Acme PMC", dataUrl: "data:image/png;base64,iVBOR", signedAtUtc: "2026-01-01T16:01:00.000Z", sha256: await sha256Text("sig-landlord") },
    ],
    seal: null,
    createdAtUtc: "2026-01-01T14:00:00.000Z",
    updatedAtUtc: "2026-01-01T16:01:00.000Z",
  };
}

describe("report seal", () => {
  it("requires both signatures", async () => {
    const t = await fixture();
    t.signatures = t.signatures.slice(0, 1);
    expect(hasBothSignatures(t)).toBe(false);
    await expect(computeReportSeal(t)).rejects.toThrow(/Both/);
  });

  it("produces a deterministic SHA-256 seal for a fixed timestamp", async () => {
    const t = await fixture();
    const a = await computeReportSeal(t, "2026-01-01T16:05:00.000Z");
    const b = await computeReportSeal(structuredClone(t), "2026-01-01T16:05:00.000Z");
    expect(isSha256Hex(a.reportSha256)).toBe(true);
    expect(a.reportSha256).toBe(b.reportSha256);
  });

  it("is independent of signature array order and object key order", async () => {
    const t = await fixture();
    const reversed = structuredClone(t);
    reversed.signatures.reverse();
    const a = await computeReportSeal(t, "2026-01-01T16:05:00.000Z");
    const b = await computeReportSeal(reversed, "2026-01-01T16:05:00.000Z");
    expect(a.reportSha256).toBe(b.reportSha256);
    expect(canonicalStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it("changes if any evidence is altered (tamper-evident) and verifies stored seals", async () => {
    const t = await fixture();
    const seal = await computeReportSeal(t, "2026-01-01T16:05:00.000Z");
    t.seal = seal;
    expect(await verifyReportSeal(t)).toBe(true);
    t.rooms[0].photos[0].condition = "Damage Noted";
    expect(await verifyReportSeal(t)).toBe(false);
  });

  it("excludes image data URLs but commits to photo hashes", async () => {
    const t = await fixture();
    const payload = buildReportPayload(t);
    const json = JSON.stringify(payload);
    expect(json).not.toContain("data:image");
    expect(json).toContain(t.rooms[0].photos[0].sha256);
  });
});

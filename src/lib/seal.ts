import type { Seal, Turnover } from "../types";
import { canonicalStringify } from "./canonical";
import { sha256Text } from "./hash";

/**
 * Build the canonical report payload that gets sealed. Image data URLs are
 * intentionally excluded; each photo is represented by its SHA-256 of the
 * original captured file, so the seal commits to the evidence without
 * depending on compression artifacts.
 */
export function buildReportPayload(t: Turnover) {
  return {
    schema: "leaselens.report.v1",
    turnoverId: t.id,
    kind: t.kind,
    property: {
      address: t.propertyAddress,
      unit: t.unit,
      state: t.stateCode,
      leaseStart: t.leaseStart,
      leaseEnd: t.leaseEnd,
    },
    parties: {
      landlord: { name: t.landlordName, email: t.landlordEmail },
      tenant: { name: t.tenantName, email: t.tenantEmail },
    },
    linkedMoveInId: t.linkedMoveInId,
    rooms: t.rooms.map((r) => ({
      name: r.name,
      photos: r.photos.map((p) => ({
        id: p.id,
        sha256: p.sha256,
        capturedAtUtc: p.capturedAtUtc,
        gps: p.gps,
        condition: p.condition,
        notes: p.notes,
        capturedBy: p.capturedBy,
      })),
    })),
    signatures: [...t.signatures]
      .sort((a, b) => a.role.localeCompare(b.role))
      .map((s) => ({
        role: s.role,
        signerName: s.signerName,
        signedAtUtc: s.signedAtUtc,
        sha256: s.sha256,
      })),
  };
}

export function hasBothSignatures(t: Turnover): boolean {
  const roles = new Set(t.signatures.map((s) => s.role));
  return roles.has("tenant") && roles.has("landlord");
}

/** Compute the combined SHA-256 report seal. Requires both signatures. */
export async function computeReportSeal(t: Turnover, sealedAtUtc = new Date().toISOString()): Promise<Seal> {
  if (!hasBothSignatures(t)) {
    throw new Error("Both the renter and the landlord need to sign before the report can be locked.");
  }
  const payload = canonicalStringify(buildReportPayload(t));
  const sigHashes = [...t.signatures].map((s) => s.sha256).sort().join("|");
  const reportSha256 = await sha256Text(payload + "\n" + sigHashes + "\n" + sealedAtUtc);
  return { reportSha256, sealedAtUtc };
}

/** Recompute and compare a stored seal (tamper check). */
export async function verifyReportSeal(t: Turnover): Promise<boolean> {
  if (!t.seal) return false;
  const again = await computeReportSeal(t, t.seal.sealedAtUtc);
  return again.reportSha256 === t.seal.reportSha256;
}

import type { Role, Turnover } from "../types";

export interface InvitePayload {
  v: 1;
  id: string;
  code: string;
  kind: Turnover["kind"];
  address: string;
  unit: string;
  state: string;
  leaseStart: string;
  leaseEnd: string;
  landlordName: string;
  landlordEmail: string;
  tenantName: string;
  tenantEmail: string;
  rooms: string[];
  from: Role;
}

function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeInvite(t: Turnover): string {
  const p: InvitePayload = {
    v: 1,
    id: t.id,
    code: t.inviteCode,
    kind: t.kind,
    address: t.propertyAddress,
    unit: t.unit,
    state: t.stateCode,
    leaseStart: t.leaseStart,
    leaseEnd: t.leaseEnd,
    landlordName: t.landlordName,
    landlordEmail: t.landlordEmail,
    tenantName: t.tenantName,
    tenantEmail: t.tenantEmail,
    rooms: t.rooms.map((r) => r.name),
    from: t.createdBy,
  };
  return b64urlEncode(JSON.stringify(p));
}

export function decodeInvite(encoded: string): InvitePayload | null {
  try {
    const p = JSON.parse(b64urlDecode(encoded)) as InvitePayload;
    if (p.v !== 1 || typeof p.id !== "string" || typeof p.code !== "string") return null;
    return p;
  } catch {
    return null;
  }
}

export function buildInviteLink(t: Turnover, origin = window.location.origin): string {
  return `${origin}/join/${t.inviteCode}?d=${encodeInvite(t)}`;
}

/** Default role for someone opening an invite link: always the opposite party. */
export function inviteeRoleFor(from: Role): Role {
  return from === "landlord" ? "tenant" : "landlord";
}

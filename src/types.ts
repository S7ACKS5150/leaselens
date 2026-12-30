export type Role = "landlord" | "tenant";
export type TurnoverKind = "move-in" | "move-out";
export type ConditionTag = "Good" | "Pre-existing Wear" | "Damage Noted";

export const CONDITION_TAGS: ConditionTag[] = ["Good", "Pre-existing Wear", "Damage Noted"];

export const DEFAULT_ROOMS = [
  "Living Room",
  "Kitchen",
  "Primary Bedroom",
  "Bathroom",
  "Entry & Hallway",
  "Utility Meters",
];

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
}

export interface EvidencePhoto {
  id: string;
  /** Compressed JPEG data URL (thumbnail-quality, kept on device) */
  dataUrl: string;
  width: number;
  height: number;
  /** SHA-256 (hex) of the ORIGINAL captured image file bytes */
  sha256: string;
  originalFileName: string;
  originalBytes: number;
  /** UTC ISO-8601 capture timestamp */
  capturedAtUtc: string;
  gps: GpsFix | null;
  condition: ConditionTag;
  notes: string;
  capturedBy: Role;
}

export interface Room {
  id: string;
  name: string;
  custom: boolean;
  photos: EvidencePhoto[];
}

export type SignerRole = "tenant" | "landlord";

export interface SignatureRecord {
  role: SignerRole;
  signerName: string;
  /** PNG data URL of the drawn signature */
  dataUrl: string;
  signedAtUtc: string;
  /** SHA-256 of the signature PNG bytes */
  sha256: string;
}

export interface Seal {
  /** Combined SHA-256 over canonical report payload + both signature hashes */
  reportSha256: string;
  sealedAtUtc: string;
}

export interface ParticipantRecord {
  role: Role;
  acceptedAtUtc: string;
}

export interface Turnover {
  id: string;
  /** Short shareable invite code */
  inviteCode: string;
  kind: TurnoverKind;
  createdBy: Role;
  propertyAddress: string;
  unit: string;
  stateCode: string;
  leaseStart: string;
  leaseEnd: string;
  landlordName: string;
  landlordEmail: string;
  tenantName: string;
  tenantEmail: string;
  /** For move-out: the linked move-in turnover id */
  linkedMoveInId: string | null;
  /** Optional PMC pilot org code when created under a pilot organization */
  orgCode?: string | null;
  /** Recorded participants who created or accepted the invite */
  participants?: ParticipantRecord[];
  /** True on the device that joined this turnover via an invite link/code */
  joinedViaInvite?: boolean;
  /** Server-verified cloud archive expiration (ISO UTC), set only via verified Stripe webhook */
  archivedUntilUtc?: string | null;
  /** Server-verified paid plan for this turnover */
  paidPlan?: "turnover" | "lease" | "portfolio" | null;
  /** Server-verified payment timestamp (ISO UTC) */
  paidVerifiedAtUtc?: string | null;
  rooms: Room[];
  signatures: SignatureRecord[];
  seal: Seal | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export function isLocked(t: Turnover): boolean {
  return t.seal !== null;
}

export function roleLabel(r: Role | SignerRole): string {
  return r === "tenant" ? "Tenant" : "Landlord / PMC";
}

export function kindLabel(k: TurnoverKind): string {
  return k === "move-in" ? "Move-In" : "Move-Out";
}

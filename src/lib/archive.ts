/**
 * LeaseLens — Server-verified Cloud Archive helpers & RPCs.
 *
 * Paid status and archive expiration come exclusively from Supabase (written by
 * the Stripe webhook Worker via `ll_record_payment`), never from URL params or
 * localStorage flags.
 */
import type { Turnover, TurnoverKind } from "../types";
import type { PaidPlanId } from "./billing";
import { getSupabaseClient, pullTurnoverById, pullTurnoverByInvite, type PullOutcome } from "./supabaseSync";

export interface ArchivedTurnoverSummary {
  id: string;
  inviteCode: string;
  kind: TurnoverKind;
  propertyAddress: string;
  unit: string;
  sealedAtUtc: string | null;
  archivedUntilUtc: string;
  paidPlan: PaidPlanId | null;
  photoCount: number;
  createdAtUtc: string;
}

export interface ServerArchiveStatus {
  id: string;
  inviteCode: string;
  archivedUntilUtc: string | null;
  paidPlan: PaidPlanId | null;
  paidVerifiedAtUtc: string | null;
  isArchived: boolean;
}

export function isTurnoverArchived(
  t: Pick<Turnover, "archivedUntilUtc"> | null | undefined,
  now = new Date(),
): boolean {
  if (!t?.archivedUntilUtc) return false;
  const exp = Date.parse(t.archivedUntilUtc);
  return Number.isFinite(exp) && exp > now.getTime();
}

export function formatArchiveDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function archiveBadgeLabel(archivedUntilUtc: string): string {
  return `Backed up until ${formatArchiveDate(archivedUntilUtc)}`;
}

function parsePaidPlan(v: unknown): PaidPlanId | null {
  return v === "turnover" || v === "lease" || v === "portfolio" ? v : null;
}

/** List all server-verified archived turnovers for a PMC/Portfolio org code. */
export async function listOrgArchivedTurnovers(orgCode: string): Promise<ArchivedTurnoverSummary[]> {
  const code = orgCode.trim().toUpperCase();
  if (!code) return [];
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client.rpc("ll_list_org_archived_turnovers", { p_org_code: code });
  if (error || !Array.isArray(data)) return [];
  return data
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object" && row.archived_until))
    .map((r) => ({
      id: String(r.id ?? ""),
      inviteCode: String(r.invite_code ?? "").toUpperCase(),
      kind: r.kind === "move-out" ? "move-out" : "move-in",
      propertyAddress: String(r.property_address ?? ""),
      unit: String(r.unit ?? ""),
      sealedAtUtc: typeof r.sealed_at === "string" ? r.sealed_at : null,
      archivedUntilUtc: String(r.archived_until),
      paidPlan: parsePaidPlan(r.paid_plan),
      photoCount: typeof r.photo_count === "number" ? r.photo_count : 0,
      createdAtUtc: String(r.created_at ?? ""),
    }));
}

/** Fetch server-verified archive status for a single turnover using its invite code. */
export async function fetchTurnoverArchiveStatus(
  turnoverId: string,
  inviteCode: string,
): Promise<ServerArchiveStatus | null> {
  const client = getSupabaseClient();
  if (!client || !turnoverId.trim() || !inviteCode.trim()) return null;
  const { data, error } = await client.rpc("ll_get_archive_status", {
    p_turnover_id: turnoverId.trim(),
    p_invite: inviteCode.trim().toUpperCase(),
  });
  if (error || !data || typeof data !== "object") return null;
  const r = data as Record<string, unknown>;
  return {
    id: String(r.id ?? turnoverId),
    inviteCode: String(r.invite_code ?? inviteCode).toUpperCase(),
    archivedUntilUtc: typeof r.archived_until === "string" ? r.archived_until : null,
    paidPlan: parsePaidPlan(r.paid_plan),
    paidVerifiedAtUtc: typeof r.paid_verified_at === "string" ? r.paid_verified_at : null,
    isArchived: Boolean(r.is_archived),
  };
}

/**
 * Restore a sealed/archived report with its photos from the cloud on any device,
 * using turnover id + invite code (or invite code alone).
 */
export async function restoreArchivedTurnover(input: {
  turnoverId?: string;
  inviteCode: string;
}): Promise<PullOutcome> {
  const code = input.inviteCode.trim().toUpperCase();
  const id = input.turnoverId?.trim();
  if (!code) return { kind: "not-found" };
  if (id) return pullTurnoverById(id, code);
  return pullTurnoverByInvite(code);
}

export interface LeaseCoverage {
  covered: boolean;
  archivedUntilUtc: string | null;
  /** True when coverage comes from the Full Lease Pack bought on the linked counterpart report. */
  viaLinkedLeasePack: boolean;
}

type CoverageFields = Pick<Turnover, "id" | "kind" | "linkedMoveInId" | "archivedUntilUtc" | "paidPlan">;

function activeLease(t: CoverageFields | null | undefined, now: Date): boolean {
  return Boolean(t && t.paidPlan === "lease" && isTurnoverArchived(t, now));
}

/**
 * A report is covered when it is itself archived, or when it is linked to the other half of a
 * lease whose Full Lease Pack ($39) was bought — even if this report was created after payment.
 */
export function leaseCoverage(
  t: CoverageFields,
  all: readonly CoverageFields[],
  now = new Date(),
): LeaseCoverage {
  if (isTurnoverArchived(t, now)) {
    return { covered: true, archivedUntilUtc: t.archivedUntilUtc ?? null, viaLinkedLeasePack: false };
  }
  if (t.linkedMoveInId) {
    const mi = all.find((x) => x.id === t.linkedMoveInId);
    if (activeLease(mi, now)) {
      return { covered: true, archivedUntilUtc: mi!.archivedUntilUtc ?? null, viaLinkedLeasePack: true };
    }
  }
  if (t.kind === "move-in") {
    const mo = all.find((x) => x.linkedMoveInId === t.id && activeLease(x, now));
    if (mo) return { covered: true, archivedUntilUtc: mo.archivedUntilUtc ?? null, viaLinkedLeasePack: true };
  }
  return { covered: false, archivedUntilUtc: null, viaLinkedLeasePack: false };
}

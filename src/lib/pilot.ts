/**
 * LeaseLens — Self-serve PMC 10-turnover pilot client helpers.
 *
 * Signing up creates an organization with free_turnovers_remaining = 10 via
 * the Supabase RPC `ll_pilot_signup` and stores the returned org code locally.
 */
import { getSupabaseClient } from "./supabaseSync";
import { trackEvent, unitsBucket } from "./analytics";

export const PILOT_ORG_STORAGE_KEY = "leaselens.pilot_org";
export const PILOT_CHANGED_EVENT = "leaselens:pilot-changed";
export const PILOT_TOTAL_FREE_TURNOVERS = 10;

export interface PilotOrg {
  orgCode: string;
  companyName: string;
  unitsManaged: number;
  freeTurnoversRemaining: number;
  totalFreeTurnovers: number;
  subscriptionStatus?: "active" | "canceled" | null;
  archivedUntilUtc?: string | null;
}

export function isActivePortfolioOrg(org: PilotOrg | null | undefined): boolean {
  return org?.subscriptionStatus === "active";
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function safeStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function notifyChanged() {
  try {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(PILOT_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

export function readPilotOrg(storage: StorageLike | undefined = safeStorage()): PilotOrg | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PILOT_ORG_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PilotOrg>;
    if (!p || typeof p.orgCode !== "string" || !p.orgCode.trim()) return null;
    return {
      orgCode: p.orgCode.trim().toUpperCase(),
      companyName: typeof p.companyName === "string" ? p.companyName : "",
      unitsManaged: typeof p.unitsManaged === "number" && Number.isFinite(p.unitsManaged) ? p.unitsManaged : 1,
      freeTurnoversRemaining:
        typeof p.freeTurnoversRemaining === "number" && Number.isFinite(p.freeTurnoversRemaining)
          ? Math.max(0, Math.floor(p.freeTurnoversRemaining))
          : 0,
      totalFreeTurnovers:
        typeof p.totalFreeTurnovers === "number" && p.totalFreeTurnovers > 0
          ? p.totalFreeTurnovers
          : PILOT_TOTAL_FREE_TURNOVERS,
      subscriptionStatus: p.subscriptionStatus === "active" || p.subscriptionStatus === "canceled" ? p.subscriptionStatus : null,
      archivedUntilUtc: typeof p.archivedUntilUtc === "string" && p.archivedUntilUtc ? p.archivedUntilUtc : null,
    };
  } catch {
    return null;
  }
}

export function savePilotOrg(org: PilotOrg, storage: StorageLike | undefined = safeStorage()): PilotOrg {
  const normalized: PilotOrg = {
    ...org,
    orgCode: org.orgCode.trim().toUpperCase(),
    freeTurnoversRemaining: Math.max(0, Math.floor(org.freeTurnoversRemaining)),
    totalFreeTurnovers: org.totalFreeTurnovers || PILOT_TOTAL_FREE_TURNOVERS,
  };
  try {
    storage?.setItem(PILOT_ORG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* ignore */
  }
  notifyChanged();
  return normalized;
}

export function clearPilotOrg(storage: StorageLike | undefined = safeStorage()): void {
  try {
    storage?.removeItem(PILOT_ORG_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  notifyChanged();
}

export function updatePilotRemaining(
  orgCode: string,
  remaining: number,
  storage: StorageLike | undefined = safeStorage(),
): PilotOrg | null {
  const cur = readPilotOrg(storage);
  if (!cur || cur.orgCode !== orgCode.trim().toUpperCase()) return cur;
  return savePilotOrg({ ...cur, freeTurnoversRemaining: Math.max(0, Math.floor(remaining)) }, storage);
}

function parseRpcOrg(data: unknown): PilotOrg | null {
  if (!data || typeof data !== "object") return null;
  const r = data as Record<string, unknown>;
  if (typeof r.org_code !== "string" || !r.org_code) return null;
  return {
    orgCode: r.org_code.toUpperCase(),
    companyName: typeof r.company_name === "string" ? r.company_name : "",
    unitsManaged: typeof r.units_managed === "number" ? r.units_managed : 1,
    freeTurnoversRemaining: typeof r.free_turnovers_remaining === "number" ? r.free_turnovers_remaining : 0,
    totalFreeTurnovers: typeof r.total_free_turnovers === "number" ? r.total_free_turnovers : PILOT_TOTAL_FREE_TURNOVERS,
    subscriptionStatus: r.subscription_status === "active" || r.subscription_status === "canceled" ? r.subscription_status : null,
    archivedUntilUtc: typeof r.archived_until === "string" && r.archived_until ? r.archived_until : null,
  };
}

export interface PilotSignupInput {
  companyName: string;
  unitsManaged: number;
  workEmail?: string;
}

export async function signupPilotOrg(input: PilotSignupInput): Promise<PilotOrg> {
  const companyName = input.companyName.trim();
  const unitsManaged = Math.floor(Number(input.unitsManaged));
  const workEmail = input.workEmail?.trim() || null;

  if (companyName.length < 2 || companyName.length > 120) {
    throw new Error("Please enter your company or property management name (2–120 characters).");
  }
  if (!Number.isFinite(unitsManaged) || unitsManaged < 1 || unitsManaged > 100000) {
    throw new Error("Please enter how many units you manage (1 or more).");
  }
  if (workEmail && (!workEmail.includes("@") || workEmail.length > 254)) {
    throw new Error("Please enter a valid work email, or leave it blank.");
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error("An internet connection is required to start the free pilot. Please check your connection and try again.");
  }

  const { data, error } = await client.rpc("ll_pilot_signup", {
    p_company_name: companyName,
    p_units_managed: unitsManaged,
    p_work_email: workEmail,
  });

  if (error) throw new Error(error.message || "Could not create pilot organization.");
  const org = parseRpcOrg(data);
  if (!org) throw new Error("Unexpected response from pilot signup.");

  savePilotOrg(org);
  void trackEvent("pilot_signup", { props: { units_bucket: unitsBucket(unitsManaged) } });
  return org;
}

export async function refreshPilotOrg(orgCode: string): Promise<PilotOrg | null> {
  const code = orgCode.trim().toUpperCase();
  if (!code) return null;
  const client = getSupabaseClient();
  if (!client) return readPilotOrg();
  try {
    const { data, error } = await client.rpc("ll_get_pilot_org", { p_org_code: code });
    if (error || !data) return null;
    const org = parseRpcOrg(data);
    if (!org) return null;
    return savePilotOrg(org);
  } catch {
    return readPilotOrg();
  }
}

export function pilotCounterLabel(org: PilotOrg): string {
  return `${org.freeTurnoversRemaining} of ${org.totalFreeTurnovers} free inspections left`;
}

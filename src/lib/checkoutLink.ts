/**
 * LeaseLens — Pricing page checkout linking rules.
 *
 * A Stripe Payment Link checkout is only useful if it carries a client_reference_id
 * (`to_<turnoverId>` or `org_<orgCode>`) that the verified webhook can match. These helpers
 * decide, for each plan, whether the Pricing page may link straight to Stripe or must first
 * attach the purchase to a report / organization.
 */
import type { PlanId } from "./billing";

export type CheckoutTarget =
  /** Link straight to Stripe with this client_reference_id. */
  | { kind: "checkout"; refId: string }
  /** One-time plan opened without a report: buyer must pick or create a report first. */
  | { kind: "pick-report" }
  /** Portfolio plan without a pilot org on this phone: set up / connect the org first. */
  | { kind: "setup-org" }
  /** The report is already archived (paid or covered by a Full Lease Pack): do not sell again. */
  | { kind: "covered" }
  | { kind: "none" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTurnoverId(v: string | null | undefined): v is string {
  return typeof v === "string" && UUID_RE.test(v.trim());
}

export function checkoutTarget(input: {
  planId: PlanId;
  turnoverParam: string | null | undefined;
  pilotOrgCode: string | null | undefined;
  /** True when the report named by ?turnover= is already archived / covered by a lease pack. */
  turnoverCovered?: boolean;
  hasCheckoutUrl: boolean;
}): CheckoutTarget {
  const { planId } = input;
  if (planId === "free" || !input.hasCheckoutUrl) return { kind: "none" };
  if (planId === "portfolio") {
    const code = input.pilotOrgCode?.trim();
    return code ? { kind: "checkout", refId: `org_${code}` } : { kind: "setup-org" };
  }
  const t = input.turnoverParam?.trim();
  if (!isTurnoverId(t)) return { kind: "pick-report" };
  if (input.turnoverCovered) return { kind: "covered" };
  return { kind: "checkout", refId: `to_${t}` };
}

/** Where /new sends the user after creating a report when it was opened from Pricing. */
export function pricingReturnPath(turnoverId: string, plan: string | null | undefined): string {
  const p = plan === "lease" ? "lease" : "turnover";
  return `/pricing?turnover=${encodeURIComponent(turnoverId)}&plan=${p}`;
}

export const PORTFOLIO_SETUP_PATH = "/pilot?subscribe=1";

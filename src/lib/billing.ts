/**
 * LeaseLens flat-fee billing catalog + Stripe Payment Link checkout.
 *
 * Payment Link URLs (https://buy.stripe.com/...) are PUBLIC checkout URLs, not secret keys,
 * so it is safe to ship them in the client bundle. Each can be overridden at build time with
 * VITE_STRIPE_LINK_TURNOVER / VITE_STRIPE_LINK_LEASE / VITE_STRIPE_LINK_PORTFOLIO.
 *
 * LeaseLens never holds or deducts from security deposit funds; all fees are billed separately.
 */

export type PaidPlanId = "turnover" | "lease" | "portfolio";
export type PlanId = "free" | PaidPlanId;

export interface Plan {
  id: PlanId;
  name: string;
  /** Who this plan is best for (shown under the plan name). */
  audience?: string;
  /** Price in US cents. For the portfolio plan this is the per-unit monthly price. */
  priceCents: number;
  priceLabel: string;
  cadence: string;
  description: string;
  features: string[];
  highlight?: string;
  /** Live Stripe Payment Link (paid plans only). */
  checkoutUrl?: string;
}

export const PORTFOLIO_UNIT_CENTS = 322;
export const PORTFOLIO_MIN_UNITS = 1;
export const PORTFOLIO_MAX_UNITS = 500;

/** Live Stripe Payment Links (NEXUS AI, livemode). Public checkout URLs, not secrets. */
export const DEFAULT_PAYMENT_LINKS: Record<PaidPlanId, string> = {
  turnover: "https://buy.stripe.com/6oU6oAcWx8Wz4h3aI3bQY01",
  lease: "https://buy.stripe.com/5kQdR21dP6Or5l78zVbQY02",
  portfolio: "https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03",
};

function pickLink(override: unknown, fallback: string): string {
  return typeof override === "string" && /^https:\/\/buy\.stripe\.com\//.test(override.trim())
    ? override.trim()
    : fallback;
}

export function paymentLinks(env: Record<string, unknown> = import.meta.env as unknown as Record<string, unknown>) {
  return {
    turnover: pickLink(env.VITE_STRIPE_LINK_TURNOVER, DEFAULT_PAYMENT_LINKS.turnover),
    lease: pickLink(env.VITE_STRIPE_LINK_LEASE, DEFAULT_PAYMENT_LINKS.lease),
    portfolio: pickLink(env.VITE_STRIPE_LINK_PORTFOLIO, DEFAULT_PAYMENT_LINKS.portfolio),
  } satisfies Record<PaidPlanId, string>;
}

export function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function clampUnits(units: number): number {
  if (!Number.isFinite(units)) return PORTFOLIO_MIN_UNITS;
  return Math.min(PORTFOLIO_MAX_UNITS, Math.max(PORTFOLIO_MIN_UNITS, Math.floor(units)));
}

/** Monthly portfolio cost in cents for a given unit count. */
export function portfolioMonthlyCents(units: number): number {
  return clampUnits(units) * PORTFOLIO_UNIT_CENTS;
}

export function getPlans(links: Record<PaidPlanId, string> = paymentLinks()): Plan[] {
  return [
    {
      id: "free",
      name: "Free First Inspection",
      audience: "Try your first move-in free",
      priceCents: 0,
      priceLabel: "$0",
      cadence: "first move-in inspection",
      description: "Your first move-in inspection is free. No card required.",
      features: ["Guided, dated, GPS-tagged photos", "Tamper-evident digital photo fingerprints", "Signed by both sides & dated PDF report"],
    },
    {
      id: "turnover",
      name: "Single Inspection Report",
      audience: "Best for renters",
      priceCents: 2500,
      priceLabel: "$25",
      cadence: "one-time",
      description: "Signed PDF report + saved online backup for one move-in or move-out. Paid reports are backed up online for 5 years.",
      features: ["Signed condition report PDF", "Tamper-evident digital photo fingerprints", "Saved online backup for 5 years"],
      checkoutUrl: links.turnover,
    },
    {
      id: "lease",
      name: "Full Lease Pack",
      audience: "Best for one full lease",
      priceCents: 3900,
      priceLabel: "$39",
      cadence: "one-time",
      description: "Move-in + move-out inspection reports with side-by-side comparison. Paid reports are backed up online for 5 years.",
      features: ["Move-in + move-out signed PDFs", "Side-by-side room comparison", "Saved online backup for 5 years"],
      highlight: "Best value for one lease",
      checkoutUrl: links.lease,
    },
    {
      id: "portfolio",
      name: "Portfolio Plan",
      audience: "For landlords with multiple units",
      priceCents: PORTFOLIO_UNIT_CENTS,
      priceLabel: "$3.22",
      cadence: "per unit / month",
      description: "Unlimited inspections across your rentals with automatic saved online backup for every report.",
      features: ["Unlimited move-in & move-out inspections", "Saved online backup while subscribed + 1 year after cancellation", "Team code & restore on any phone"],
      checkoutUrl: links.portfolio,
    },
  ];
}

export function planName(id: PlanId): string {
  return getPlans().find((p) => p.id === id)?.name ?? id;
}

export const PLAN_STORAGE_KEY = "leaselens.plan";

export interface UpgradeReturn {
  upgraded: boolean;
  plan: PaidPlanId | null;
}

/** Parse ?upgraded=1&plan=... from a location search string. */
export function parseUpgradeReturn(search: string): UpgradeReturn {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("upgraded") !== "1") return { upgraded: false, plan: null };
  const raw = params.get("plan");
  const plan = raw === "turnover" || raw === "lease" || raw === "portfolio" ? raw : null;
  return { upgraded: true, plan };
}

/** Remove the upgrade query params from a URL, keeping other params and the hash. */
export function stripUpgradeParams(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("upgraded");
  url.searchParams.delete("plan");
  return url.pathname + (url.searchParams.toString() ? "?" + url.searchParams.toString() : "") + url.hash;
}

export const UPGRADE_MESSAGE = "Payment received — your saved online backup activates automatically as soon as Stripe confirms!";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export const PLAN_CHANGED_EVENT = "leaselens:plan-changed";

export interface StoredPlan {
  plan: PaidPlanId;
  recordedAtUtc: string;
}

export function recordPlan(plan: PaidPlanId | null, storage: StorageLike | undefined = safeStorage(), now = new Date()): StoredPlan | null {
  if (!plan || !storage) return null;
  const value: StoredPlan = { plan, recordedAtUtc: now.toISOString() };
  try {
    storage.setItem(PLAN_STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
  try {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(PLAN_CHANGED_EVENT));
  } catch {
    /* no window */
  }
  return value;
}

export function readStoredPlan(storage: StorageLike | undefined = safeStorage()): StoredPlan | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPlan;
    return parsed.plan === "turnover" || parsed.plan === "lease" || parsed.plan === "portfolio" ? parsed : null;
  } catch {
    return null;
  }
}

function safeStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Append Stripe's documented `client_reference_id` query parameter to a Payment Link URL.
 * Stripe accepts alphanumeric characters, dashes, and underscores up to 200 characters.
 */
export function sanitizeClientReferenceId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 200);
  return cleaned.length > 0 ? cleaned : null;
}

export function buildCheckoutUrl(baseUrl: string, clientReferenceId?: string | null): string {
  const ref = sanitizeClientReferenceId(clientReferenceId);
  if (!ref) return baseUrl;
  try {
    const u = new URL(baseUrl);
    u.searchParams.set("client_reference_id", ref);
    return u.toString();
  } catch {
    return baseUrl;
  }
}

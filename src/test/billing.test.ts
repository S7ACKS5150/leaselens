import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAYMENT_LINKS,
  formatUsd,
  getPlans,
  parseUpgradeReturn,
  paymentLinks,
  PLAN_STORAGE_KEY,
  portfolioMonthlyCents,
  readStoredPlan,
  recordPlan,
  stripUpgradeParams,
  UPGRADE_MESSAGE,
} from "../lib/billing";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    dump: () => m,
  };
}

describe("billing catalog", () => {
  it("lists Free Pilot plus the three flat-fee plans at $25, $39 and $3.22/unit/mo", () => {
    const plans = getPlans();
    expect(plans.map((p) => p.id)).toEqual(["free", "turnover", "lease", "portfolio"]);
    const byId = Object.fromEntries(plans.map((p) => [p.id, p]));
    expect(byId.free.priceCents).toBe(0);
    expect(byId.turnover.priceCents).toBe(2500);
    expect(byId.turnover.priceLabel).toBe("$25");
    expect(byId.lease.priceCents).toBe(3900);
    expect(byId.lease.priceLabel).toBe("$39");
    expect(byId.lease.highlight).toMatch(/best value/i);
    expect(byId.portfolio.priceCents).toBe(322);
    expect(byId.portfolio.priceLabel).toBe("$3.22");
    expect(byId.portfolio.cadence).toMatch(/unit \/ month/);
  });

  it("uses live buy.stripe.com links by default and honors VITE_STRIPE_LINK_* overrides", () => {
    expect(DEFAULT_PAYMENT_LINKS).toEqual({
      turnover: "https://buy.stripe.com/6oU6oAcWx8Wz4h3aI3bQY01",
      lease: "https://buy.stripe.com/5kQdR21dP6Or5l78zVbQY02",
      portfolio: "https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03",
    });
    const defaults = paymentLinks({});
    for (const p of getPlans(defaults).filter((p) => p.id !== "free")) {
      expect(p.checkoutUrl).toMatch(/^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/);
    }
    const links = paymentLinks({ VITE_STRIPE_LINK_LEASE: "https://buy.stripe.com/override123", VITE_STRIPE_LINK_TURNOVER: "not-a-link" });
    expect(links.lease).toBe("https://buy.stripe.com/override123");
    expect(links.turnover).toBe(DEFAULT_PAYMENT_LINKS.turnover);
    expect(getPlans(links).find((p) => p.id === "lease")?.checkoutUrl).toBe(links.lease);
  });
});

describe("portfolio estimator", () => {
  it("computes units × $3.22/mo", () => {
    expect(portfolioMonthlyCents(1)).toBe(322);
    expect(portfolioMonthlyCents(10)).toBe(3220);
    expect(portfolioMonthlyCents(250)).toBe(80500);
    expect(formatUsd(portfolioMonthlyCents(10))).toBe("$32.20");
  });

  it("clamps unit counts to 1–500 whole units", () => {
    expect(portfolioMonthlyCents(0)).toBe(322);
    expect(portfolioMonthlyCents(-4)).toBe(322);
    expect(portfolioMonthlyCents(9999)).toBe(500 * 322);
    expect(portfolioMonthlyCents(2.7)).toBe(644);
    expect(portfolioMonthlyCents(Number.NaN)).toBe(322);
  });
});

describe("Stripe return handling", () => {
  it("detects ?upgraded=1 and the plan", () => {
    expect(parseUpgradeReturn("?upgraded=1&plan=turnover")).toEqual({ upgraded: true, plan: "turnover" });
    expect(parseUpgradeReturn("upgraded=1&plan=lease")).toEqual({ upgraded: true, plan: "lease" });
    expect(parseUpgradeReturn("?upgraded=1&plan=portfolio")).toEqual({ upgraded: true, plan: "portfolio" });
    expect(parseUpgradeReturn("?upgraded=1&plan=bogus")).toEqual({ upgraded: true, plan: null });
    expect(parseUpgradeReturn("?plan=lease")).toEqual({ upgraded: false, plan: null });
    expect(parseUpgradeReturn("")).toEqual({ upgraded: false, plan: null });
  });

  it("records the plan badge in storage and reads it back", () => {
    const s = memStorage();
    expect(readStoredPlan(s)).toBeNull();
    const { plan } = parseUpgradeReturn("?upgraded=1&plan=portfolio");
    recordPlan(plan, s, new Date("2026-12-17T18:00:00Z"));
    expect(readStoredPlan(s)).toEqual({ plan: "portfolio", recordedAtUtc: "2026-12-17T18:00:00.000Z" });
    expect(s.dump().has(PLAN_STORAGE_KEY)).toBe(true);
    recordPlan(null, s);
    expect(readStoredPlan(s)?.plan).toBe("portfolio");
  });

  it("strips upgrade params from the URL but keeps the rest", () => {
    expect(stripUpgradeParams("https://leaselens.leaselens-app.workers.dev/?upgraded=1&plan=lease")).toBe("/");
    expect(stripUpgradeParams("https://x.dev/pricing?upgraded=1&plan=lease&ref=a#top")).toBe("/pricing?ref=a#top");
  });

  it("uses the warm confirmation copy", () => {
    expect(UPGRADE_MESSAGE).toBe("Payment received — thank you for upgrading LeaseLens!");
  });
});

describe("checkout client_reference_id helper", () => {
  it("appends sanitized client_reference_id to Stripe Payment Links", async () => {
    const { buildCheckoutUrl, sanitizeClientReferenceId } = await import("../lib/billing");
    expect(sanitizeClientReferenceId("org_PMC-1234ABCD")).toBe("org_PMC-1234ABCD");
    expect(sanitizeClientReferenceId("bad chars!@# $%")).toBe("badchars");
    expect(sanitizeClientReferenceId("")).toBeNull();
    const url = buildCheckoutUrl("https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03", "org_PMC-1234ABCD");
    expect(url).toBe("https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03?client_reference_id=org_PMC-1234ABCD");
    expect(buildCheckoutUrl("https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03", null)).toBe(
      "https://buy.stripe.com/00wbIU7CddcP8xjdUfbQY03",
    );
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifySourceParam,
  getOrCreateDeviceId,
  isAllowedEvent,
  sanitizeProps,
  trackEvent,
  unitsBucket,
} from "../lib/analytics";
import { __setSupabaseClientForTests } from "../lib/supabaseSync";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
  };
}

afterEach(() => {
  __setSupabaseClientForTests(undefined);
});

describe("anonymous funnel analytics", () => {
  it("generates and persists a random anonymous device id", () => {
    const store = memStorage();
    const id1 = getOrCreateDeviceId(store);
    const id2 = getOrCreateDeviceId(store);
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^[a-zA-Z0-9_-]{8,64}$/);
  });

  it("strips PII keys and bounds string props", () => {
    const clean = sanitizeProps({
      plan: "portfolio",
      email: "user@example.com",
      name: "Alice",
      address: "123 Main",
      ip: "1.2.3.4",
      count: 3,
      sealed: true,
    });
    expect(clean).toEqual({ plan: "portfolio", count: 3, sealed: true });
  });

  it("validates event names against the allowlist", () => {
    expect(isAllowedEvent("turnover_created")).toBe(true);
    expect(isAllowedEvent("pilot_signup")).toBe(true);
    expect(isAllowedEvent("guide_cta_clicked")).toBe(true);
    expect(isAllowedEvent("footer_link_opened")).toBe(true);
    expect(isAllowedEvent("arbitrary_event")).toBe(false);
  });

  it("classifies ?src= query params for guides and PDF footer links", () => {
    expect(classifySourceParam("?src=guide-colorado")).toEqual({
      src: "guide-colorado",
      event: "guide_cta_clicked",
      stateSlug: "colorado",
    });
    expect(classifySourceParam("?src=pdf")).toEqual({
      src: "pdf",
      event: "footer_link_opened",
    });
    expect(classifySourceParam("?src=invite")).toEqual({
      src: "invite",
      event: null,
    });
  });

  it("calls ll_track_event RPC and fails silently when unconfigured or errored", async () => {
    __setSupabaseClientForTests(null);
    expect(await trackEvent("pricing_viewed")).toBe(false);

    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    __setSupabaseClientForTests({ rpc } as never);
    const ok = await trackEvent("checkout_returned", { props: { plan: "lease", email: "strip@me.com" } });
    expect(ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("ll_track_event", expect.objectContaining({
      p_event_name: "checkout_returned",
      p_turnover_id: null,
      p_props: { plan: "lease" },
    }));

    const failingRpc = vi.fn().mockRejectedValue(new Error("network down"));
    __setSupabaseClientForTests({ rpc: failingRpc } as never);
    expect(await trackEvent("pricing_viewed")).toBe(false);
  });

  it("buckets unit counts without storing exact PII", () => {
    expect(unitsBucket(5)).toBe("1-10");
    expect(unitsBucket(25)).toBe("11-50");
    expect(unitsBucket(120)).toBe("51-200");
    expect(unitsBucket(500)).toBe("200+");
  });
});

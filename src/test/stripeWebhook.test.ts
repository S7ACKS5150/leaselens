import { describe, expect, it, vi } from "vitest";
import {
  computeStripeSignature,
  extractStripePaymentData,
  handleStripeWebhook,
  parseClientReferenceId,
  parseStripeSignatureHeader,
  verifyStripeSignature,
  type Env,
} from "../../workers/stripe-webhook/src/index";

const TEST_ENV: Env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  STRIPE_WEBHOOK_SECRET: "whsec_test_secret_1234567890",
  LL_WEBHOOK_RPC_SECRET: "rpc_shared_secret_abcdef",
};

describe("Stripe webhook signature verification", () => {
  it("parses valid Stripe-Signature headers including rotated v1 keys", () => {
    const sig1 = "a".repeat(64);
    const sig2 = "b".repeat(64);
    const parsed = parseStripeSignatureHeader(`t=1700000000,v1=${sig1},v1=${sig2}`);
    expect(parsed).toEqual({ timestamp: 1700000000, v1Signatures: [sig1, sig2] });
    expect(parseStripeSignatureHeader("malformed")).toBeNull();
    expect(parseStripeSignatureHeader(null)).toBeNull();
  });

  it("verifies valid HMAC-SHA256 signatures and rejects invalid or expired ones", async () => {
    const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const now = 1767000000;
    const validSig = await computeStripeSignature(body, now, TEST_ENV.STRIPE_WEBHOOK_SECRET);

    expect(await verifyStripeSignature(body, `t=${now},v1=${validSig}`, TEST_ENV.STRIPE_WEBHOOK_SECRET, now + 10)).toBe(true);
    // Multi-v1 rotation support
    expect(await verifyStripeSignature(body, `t=${now},v1=${"0".repeat(64)},v1=${validSig}`, TEST_ENV.STRIPE_WEBHOOK_SECRET, now + 10)).toBe(true);
    // Tampered body
    expect(await verifyStripeSignature(body + " ", `t=${now},v1=${validSig}`, TEST_ENV.STRIPE_WEBHOOK_SECRET, now + 10)).toBe(false);
    // Wrong secret
    expect(await verifyStripeSignature(body, `t=${now},v1=${validSig}`, "whsec_wrong", now + 10)).toBe(false);
    // Expired timestamp (> 300s)
    expect(await verifyStripeSignature(body, `t=${now},v1=${validSig}`, TEST_ENV.STRIPE_WEBHOOK_SECRET, now + 301)).toBe(false);
  });
});

describe("client_reference_id parsing & Stripe event extraction", () => {
  it("parses turnover UUID and org code references cleanly", () => {
    expect(parseClientReferenceId("to_11111111-2222-4333-8444-555555555555")).toEqual({
      kind: "turnover",
      turnoverId: "11111111-2222-4333-8444-555555555555",
    });
    expect(parseClientReferenceId("org_PMC-AB12CD34")).toEqual({
      kind: "org",
      orgCode: "PMC-AB12CD34",
    });
    expect(parseClientReferenceId("to_not-a-uuid")).toEqual({ kind: "none" });
    expect(parseClientReferenceId("")).toEqual({ kind: "none" });
    expect(parseClientReferenceId(null)).toEqual({ kind: "none" });
  });

  it("extracts payment fields for checkout.session.completed, invoice.paid, and customer.subscription.deleted", () => {
    const oneTime = extractStripePaymentData({
      id: "evt_one",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_1",
          mode: "payment",
          amount_total: 3900,
          currency: "USD",
          client_reference_id: "to_11111111-2222-4333-8444-555555555555",
          customer: "cus_1",
        },
      },
    });
    expect(oneTime?.planHint).toBe("lease");
    expect(oneTime?.amountCents).toBe(3900);

    const inv = extractStripePaymentData({
      id: "evt_inv",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_1",
          subscription: "sub_1",
          customer: "cus_1",
          amount_paid: 3220,
          currency: "usd",
        },
      },
    });
    expect(inv?.planHint).toBe("portfolio");
    expect(inv?.stripeSubscriptionId).toBe("sub_1");

    const del = extractStripePaymentData({
      id: "evt_del",
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_1", customer: "cus_1" } },
    });
    expect(del?.stripeSubscriptionId).toBe("sub_1");
    expect(del?.planHint).toBe("portfolio");
  });
});

describe("handleStripeWebhook idempotency & unmatched handling", () => {
  it("rejects missing or invalid signatures with 400", async () => {
    const req = new Request("https://example.workers.dev/stripe/webhook", {
      method: "POST",
      body: JSON.stringify({ id: "evt_bad", type: "checkout.session.completed", data: { object: {} } }),
    });
    const res = await handleStripeWebhook(req, TEST_ENV);
    expect(res.status).toBe(400);
  });

  it("handles valid events, duplicates, and unmatched client_reference_id with 200", async () => {
    const seen = new Set<string>();
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      expect(body.p_webhook_secret).toBe(TEST_ENV.LL_WEBHOOK_RPC_SECRET);
      const id = String(body.p_stripe_event_id);
      if (seen.has(id)) {
        return Response.json({ duplicate: true, status: "matched" });
      }
      seen.add(id);
      const status = body.p_client_reference_id ? "matched" : "unmatched";
      return Response.json({ duplicate: false, status });
    }) as unknown as typeof fetch;

    const sendSigned = async (payload: object) => {
      const raw = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000);
      const sig = await computeStripeSignature(raw, ts, TEST_ENV.STRIPE_WEBHOOK_SECRET);
      const req = new Request("https://example.workers.dev/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": `t=${ts},v1=${sig}` },
        body: raw,
      });
      return handleStripeWebhook(req, TEST_ENV, fetchMock);
    };

    // First delivery -> matched
    const evt = {
      id: "evt_idemp_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", mode: "payment", amount_total: 2500, client_reference_id: "to_11111111-2222-4333-8444-555555555555" } },
    };
    const r1 = await sendSigned(evt);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toMatchObject({ received: true, duplicate: false, status: "matched" });

    // Second delivery of same Stripe event id -> idempotent duplicate: true, 200
    const r2 = await sendSigned(evt);
    expect(r2.status).toBe(200);
    expect(await r2.json()).toMatchObject({ received: true, duplicate: true, status: "matched" });

    // Missing client_reference_id -> recorded as unmatched, returns 200
    const r3 = await sendSigned({
      id: "evt_unmatched_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_2", mode: "payment", amount_total: 2500 } },
    });
    expect(r3.status).toBe(200);
    expect(await r3.json()).toMatchObject({ received: true, duplicate: false, status: "unmatched" });
  });
});

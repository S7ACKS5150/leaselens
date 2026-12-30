/**
 * LeaseLens — Stripe Webhook Cloudflare Worker.
 *
 * Verifies Stripe-Signature (HMAC-SHA256 + timestamp tolerance) using Web Crypto,
 * parses client_reference_id (to_<turnoverId> or org_<orgCode>), and calls the
 * Supabase SECURITY DEFINER RPC `ll_record_payment` authenticated with a shared
 * secret hash (no Supabase service-role key required).
 */

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  LL_WEBHOOK_RPC_SECRET: string;
}

export const HANDLED_STRIPE_EVENTS = new Set([
  "checkout.session.completed",
  "invoice.paid",
  "customer.subscription.deleted",
]);

export const DEFAULT_TOLERANCE_SECONDS = 300;

export interface ParsedSignatureHeader {
  timestamp: number;
  v1Signatures: string[];
}

export function parseStripeSignatureHeader(header: string | null): ParsedSignatureHeader | null {
  if (!header) return null;
  let timestamp = NaN;
  const v1Signatures: string[] = [];
  for (const part of header.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") {
      const n = Number(val);
      if (Number.isInteger(n) && n > 0) timestamp = n;
    } else if (key === "v1" && /^[0-9a-f]{64}$/i.test(val)) {
      v1Signatures.push(val.toLowerCase());
    }
  }
  if (!Number.isFinite(timestamp) || v1Signatures.length === 0) return null;
  return { timestamp, v1Signatures };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeStripeSignature(
  rawBody: string,
  timestamp: number,
  secret: string,
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  return Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = DEFAULT_TOLERANCE_SECONDS,
): Promise<boolean> {
  if (!secret || !signatureHeader) return false;
  const parsed = parseStripeSignatureHeader(signatureHeader);
  if (!parsed) return false;
  if (Math.abs(nowSec - parsed.timestamp) > toleranceSec) return false;
  const expected = await computeStripeSignature(rawBody, parsed.timestamp, secret);
  return parsed.v1Signatures.some((sig) => timingSafeEqualHex(expected, sig));
}

export type ParsedClientReference =
  | { kind: "turnover"; turnoverId: string }
  | { kind: "org"; orgCode: string }
  | { kind: "none" };

export function parseClientReferenceId(raw: string | null | undefined): ParsedClientReference {
  if (!raw) return { kind: "none" };
  const trimmed = raw.trim();
  if (/^to_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return { kind: "turnover", turnoverId: trimmed.slice(3).toLowerCase() };
  }
  if (/^org_[a-z0-9-]+$/i.test(trimmed) && trimmed.length >= 6 && trimmed.length <= 40) {
    return { kind: "org", orgCode: trimmed.slice(4).toUpperCase() };
  }
  return { kind: "none" };
}

export interface ExtractedStripePayment {
  stripeEventId: string;
  eventType: string;
  objectId: string | null;
  clientReferenceId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  amountCents: number;
  currency: string;
  planHint: "turnover" | "lease" | "portfolio" | null;
}

function asStr(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export function extractStripePaymentData(event: {
  id?: unknown;
  type?: unknown;
  data?: { object?: Record<string, unknown> };
}): ExtractedStripePayment | null {
  const stripeEventId = asStr(event.id);
  const eventType = asStr(event.type);
  const obj = event.data?.object;
  if (!stripeEventId || !eventType || !obj || typeof obj !== "object") return null;

  const objectId = asStr(obj.id);
  const clientReferenceId = asStr(obj.client_reference_id);
  const stripeCustomerId = asStr(obj.customer);
  const currency = (asStr(obj.currency) ?? "usd").toLowerCase();

  if (eventType === "checkout.session.completed") {
    const mode = asStr(obj.mode);
    const amountCents = Number(obj.amount_total ?? 0) || 0;
    const stripeSubscriptionId = asStr(obj.subscription);
    const parsedRef = parseClientReferenceId(clientReferenceId);
    const planHint: "turnover" | "lease" | "portfolio" | null =
      mode === "subscription" || parsedRef.kind === "org"
        ? "portfolio"
        : amountCents === 3900
          ? "lease"
          : amountCents === 2500
            ? "turnover"
            : null;
    return {
      stripeEventId,
      eventType,
      objectId,
      clientReferenceId,
      stripeCustomerId,
      stripeSubscriptionId,
      amountCents,
      currency,
      planHint,
    };
  }

  if (eventType === "invoice.paid") {
    const amountCents = Number(obj.amount_paid ?? 0) || 0;
    const parentSub =
      typeof obj.parent === "object" && obj.parent !== null
        ? asStr((obj.parent as { subscription_details?: { subscription?: unknown } }).subscription_details?.subscription)
        : null;
    const stripeSubscriptionId = asStr(obj.subscription) ?? parentSub;
    return {
      stripeEventId,
      eventType,
      objectId,
      clientReferenceId,
      stripeCustomerId,
      stripeSubscriptionId,
      amountCents,
      currency,
      planHint: "portfolio",
    };
  }

  if (eventType === "customer.subscription.deleted") {
    return {
      stripeEventId,
      eventType,
      objectId,
      clientReferenceId: null,
      stripeCustomerId,
      stripeSubscriptionId: objectId,
      amountCents: 0,
      currency,
      planHint: "portfolio",
    };
  }

  return null;
}

export async function handleStripeWebhook(
  req: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.LL_WEBHOOK_RPC_SECRET || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    return Response.json({ error: "Webhook worker not configured" }, { status: 503 });
  }

  const rawBody = await req.text();
  const sigHeader = req.headers.get("stripe-signature");
  const valid = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) {
    return Response.json({ error: "Invalid Stripe signature" }, { status: 400 });
  }

  let event: { id?: unknown; type?: unknown; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventType = asStr(event.type);
  if (!eventType || !HANDLED_STRIPE_EVENTS.has(eventType)) {
    return Response.json({ received: true, ignored: true });
  }

  const extracted = extractStripePaymentData(event);
  if (!extracted) {
    return Response.json({ received: true, status: "unmatched" });
  }

  const rpcUrl = `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/ll_record_payment`;
  const rpcRes = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_PUBLISHABLE_KEY}`,
    },
    body: JSON.stringify({
      p_webhook_secret: env.LL_WEBHOOK_RPC_SECRET,
      p_stripe_event_id: extracted.stripeEventId,
      p_event_type: extracted.eventType,
      p_object_id: extracted.objectId,
      p_client_reference_id: extracted.clientReferenceId,
      p_stripe_customer_id: extracted.stripeCustomerId,
      p_stripe_subscription_id: extracted.stripeSubscriptionId,
      p_amount_cents: extracted.amountCents,
      p_currency: extracted.currency,
      p_plan_hint: extracted.planHint,
    }),
  });

  if (!rpcRes.ok) {
    const errText = await rpcRes.text().catch(() => "");
    return Response.json({ error: "Database recording failed", detail: errText.slice(0, 200) }, { status: 500 });
  }

  const data = await rpcRes.json().catch(() => ({}));
  return Response.json({ received: true, ...(typeof data === "object" && data !== null ? data : {}) });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/stripe/webhook") {
      return handleStripeWebhook(req, env);
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, service: "leaselens-stripe-webhook" });
    }
    return new Response("Not found", { status: 404 });
  },
};

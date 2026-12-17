/**
 * LeaseLens — Cloudflare Worker (Free tier)
 *  - Scheduled: 30-day move-out reminders for turnovers whose lease_end is ~30 days away.
 *  - HTTP POST /stripe/webhook: records Stripe events for flat per-turnover / portfolio fees.
 *
 * Billing is always a flat fee charged OUTSIDE the security deposit. LeaseLens never
 * holds, deducts, or touches deposit funds.
 */

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  RESEND_API_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  APP_URL: string;
  REMINDER_DAYS_BEFORE: string;
  EMAIL_FROM: string;
}

interface TurnoverRow {
  id: string;
  kind: "move-in" | "move-out";
  property_address: string;
  unit: string | null;
  lease_end: string;
  landlord_name: string;
  landlord_email: string | null;
  tenant_name: string;
  tenant_email: string | null;
}

function sbHeaders(env: Env): HeadersInit {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
}

function isoDatePlusDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function findDueTurnovers(env: Env): Promise<TurnoverRow[]> {
  const days = Number(env.REMINDER_DAYS_BEFORE || "30");
  const target = isoDatePlusDays(days);
  const url =
    `${env.SUPABASE_URL}/rest/v1/turnovers?select=id,kind,property_address,unit,lease_end,landlord_name,landlord_email,tenant_name,tenant_email` +
    `&kind=eq.move-in&reminder_30d_sent_at=is.null&lease_end=lte.${target}&lease_end=gte.${isoDatePlusDays(0)}`;
  const res = await fetch(url, { headers: sbHeaders(env) });
  if (!res.ok) throw new Error(`Supabase query failed: ${res.status}`);
  return (await res.json()) as TurnoverRow[];
}

async function sendEmail(env: Env, to: string, subject: string, text: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.log(`[dry-run] email to ${to}: ${subject}`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
  });
  return res.ok;
}

async function markSent(env: Env, id: string): Promise<void> {
  await fetch(`${env.SUPABASE_URL}/rest/v1/turnovers?id=eq.${id}`, {
    method: "PATCH",
    headers: { ...sbHeaders(env), Prefer: "return=minimal" },
    body: JSON.stringify({ reminder_30d_sent_at: new Date().toISOString() }),
  });
}

export async function runReminders(env: Env): Promise<{ checked: number; sent: number }> {
  const rows = await findDueTurnovers(env);
  let sent = 0;
  for (const t of rows) {
    const place = `${t.property_address}${t.unit ? " Unit " + t.unit : ""}`;
    const link = `${env.APP_URL}/new?kind=move-out&from=${t.id}`;
    const subject = `LeaseLens: move-out inspection coming up for ${place}`;
    const body = (name: string) =>
      `Hi ${name},\n\nThe lease for ${place} ends on ${t.lease_end}. Schedule the LeaseLens move-out walk-through so both parties have a neutral, signed condition record:\n${link}\n\nLeaseLens never holds or touches security deposit funds.\n`;
    const results = await Promise.all([
      t.tenant_email ? sendEmail(env, t.tenant_email, subject, body(t.tenant_name)) : Promise.resolve(false),
      t.landlord_email ? sendEmail(env, t.landlord_email, subject, body(t.landlord_name)) : Promise.resolve(false),
    ]);
    if (results.some(Boolean) || !env.RESEND_API_KEY) {
      await markSent(env, t.id);
      sent++;
    }
  }
  return { checked: rows.length, sent };
}

/** Verify a Stripe webhook signature (HMAC-SHA256) with Web Crypto. */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, toleranceSec = 300): Promise<boolean> {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const ts = Number(parts.t);
  const sig = parts.v1;
  if (!ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - ts) > toleranceSec) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${payload}`)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

async function handleStripeWebhook(req: Request, env: Env): Promise<Response> {
  const payload = await req.text();
  if (!env.STRIPE_WEBHOOK_SECRET) return new Response("Webhook not configured", { status: 503 });
  if (!(await verifyStripeSignature(payload, req.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) {
    return new Response("Invalid signature", { status: 400 });
  }
  const event = JSON.parse(payload) as { id: string; type: string; data: { object: Record<string, unknown> } };
  if (event.type === "checkout.session.completed" || event.type === "invoice.paid") {
    const obj = event.data.object;
    const metadata = (obj.metadata ?? {}) as Record<string, string>;
    await fetch(`${env.SUPABASE_URL}/rest/v1/billing_events`, {
      method: "POST",
      headers: { ...sbHeaders(env), Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        stripe_event_id: event.id,
        organization_id: metadata.organization_id ?? null,
        turnover_id: metadata.turnover_id ?? null,
        kind: metadata.kind === "portfolio_unit" ? "portfolio_unit" : "per_turnover",
        amount_cents: Number(obj.amount_total ?? obj.amount_paid ?? 0),
      }),
    });
  }
  return Response.json({ received: true });
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runReminders(env).then((r) => console.log("reminders", r)));
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/stripe/webhook") return handleStripeWebhook(req, env);
    if (req.method === "GET" && url.pathname === "/health") return Response.json({ ok: true, service: "leaselens-moveout-reminders" });
    return new Response("Not found", { status: 404 });
  },
};

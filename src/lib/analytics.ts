/**
 * LeaseLens — anonymous funnel tracking.
 *
 * No personal data is ever sent: no names, emails, addresses, photos, or IPs.
 * Uses a random per-device anonymous ID stored in localStorage and inserts only
 * through the rate-limited Supabase RPC `ll_track_event`.
 *
 * Every call fails silently and never blocks the app.
 */
import { getSupabaseClient } from "./supabaseSync";

export const ALLOWED_EVENTS = [
  "turnover_created",
  "photos_added",
  "invite_shared",
  "invite_accepted",
  "sealed",
  "pdf_downloaded",
  "pricing_viewed",
  "checkout_returned",
  "pilot_signup",
  "guide_cta_clicked",
  "footer_link_opened",
] as const;

export type FunnelEventName = (typeof ALLOWED_EVENTS)[number];

const ALLOWED_SET = new Set<string>(ALLOWED_EVENTS);
const PII_KEYS = new Set(["email", "name", "address", "phone", "ip", "ip_address", "landlord_name", "tenant_name"]);

export const DEVICE_ID_STORAGE_KEY = "leaselens.device_id";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function safeStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function getOrCreateDeviceId(storage: StorageLike | undefined = safeStorage()): string {
  try {
    const existing = storage?.getItem(DEVICE_ID_STORAGE_KEY)?.trim();
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
  } catch {
    /* ignore */
  }
  const fresh =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : "dev_" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  try {
    storage?.setItem(DEVICE_ID_STORAGE_KEY, fresh);
  } catch {
    /* ignore */
  }
  return fresh;
}

export type SafePropValue = string | number | boolean;

export function sanitizeProps(props?: Record<string, SafePropValue | null | undefined>): Record<string, SafePropValue> {
  if (!props || typeof props !== "object") return {};
  const clean: Record<string, SafePropValue> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!k || k.length > 40 || PII_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string") clean[k] = v.slice(0, 80);
    else if (typeof v === "number" && Number.isFinite(v)) clean[k] = v;
    else if (typeof v === "boolean") clean[k] = v;
  }
  return clean;
}

export function isAllowedEvent(name: string): name is FunnelEventName {
  return ALLOWED_SET.has(name);
}

export interface TrackOptions {
  turnoverId?: string | null;
  props?: Record<string, SafePropValue | null | undefined>;
}

/**
 * Record an anonymous funnel event via Supabase RPC `ll_track_event`.
 * Fails silently and returns false when offline, unconfigured, or rate-limited.
 */
export async function trackEvent(eventName: FunnelEventName, opts: TrackOptions = {}): Promise<boolean> {
  try {
    if (!isAllowedEvent(eventName)) return false;
    const client = getSupabaseClient();
    if (!client) return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    const deviceId = getOrCreateDeviceId();
    const { data, error } = await client.rpc("ll_track_event", {
      p_device_id: deviceId,
      p_event_name: eventName,
      p_turnover_id: opts.turnoverId ?? null,
      p_props: sanitizeProps(opts.props),
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** Parse ?src=... query param into a funnel event, if applicable. */
export function classifySourceParam(search: string): {
  src: string;
  event: "guide_cta_clicked" | "footer_link_opened" | null;
  stateSlug?: string;
} {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const src = (params.get("src") ?? "").trim().toLowerCase();
  if (!src) return { src: "", event: null };
  if (src.startsWith("guide-")) {
    return { src, event: "guide_cta_clicked", stateSlug: src.slice("guide-".length) || undefined };
  }
  if (src === "pdf" || src.startsWith("pdf-")) {
    return { src, event: "footer_link_opened" };
  }
  return { src, event: null };
}

const trackedPageSources = new Set<string>();

/** Track a landing ?src= parameter once per page session (avoids StrictMode duplicates). */
export function trackSourceLanding(search: string, pathname = ""): void {
  const parsed = classifySourceParam(search);
  if (!parsed.event) return;
  const key = `${pathname}|${parsed.event}|${parsed.src}`;
  if (trackedPageSources.has(key)) return;
  trackedPageSources.add(key);
  void trackEvent(parsed.event, {
    props: {
      source: parsed.src,
      ...(parsed.stateSlug ? { state: parsed.stateSlug } : {}),
    },
  });
}

export function unitsBucket(units: number): string {
  if (units <= 10) return "1-10";
  if (units <= 50) return "11-50";
  if (units <= 200) return "51-200";
  return "200+";
}

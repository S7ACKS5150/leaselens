import { get, set, del, keys } from "idb-keyval";
import type { Role, Turnover } from "../types";

const PREFIX = "leaselens:turnover:";
const ROLE_KEY = "leaselens:role";

export async function saveTurnover(t: Turnover, opts: { touch?: boolean } = {}): Promise<void> {
  if (opts.touch !== false) t.updatedAtUtc = new Date().toISOString();
  await set(PREFIX + t.id, t);
  // Offline-first: notify cloud sync in the background; never let sync break a local save.
  if (opts.touch !== false) notifySaved(t.id);
}

type SaveListener = (id: string) => void;
const saveListeners = new Set<SaveListener>();
export function onTurnoverSaved(l: SaveListener): () => void {
  saveListeners.add(l);
  return () => saveListeners.delete(l);
}
function notifySaved(id: string) {
  for (const l of saveListeners) {
    try {
      l(id);
    } catch {
      /* ignore listener errors */
    }
  }
}

export async function getTurnover(id: string): Promise<Turnover | undefined> {
  return (await get(PREFIX + id)) as Turnover | undefined;
}

export async function deleteTurnover(id: string): Promise<void> {
  await del(PREFIX + id);
}

export async function listTurnovers(): Promise<Turnover[]> {
  const all = (await keys()) as IDBValidKey[];
  const ids = all.filter((k): k is string => typeof k === "string" && k.startsWith(PREFIX));
  const items = await Promise.all(ids.map((k) => get(k) as Promise<Turnover>));
  return items
    .filter(Boolean)
    .sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
}

export async function findByInviteCode(code: string): Promise<Turnover | undefined> {
  const c = code.trim().toUpperCase();
  return (await listTurnovers()).find((t) => t.inviteCode === c);
}

export function getRole(): Role {
  try {
    const r = localStorage.getItem(ROLE_KEY);
    return r === "tenant" ? "tenant" : "landlord";
  } catch {
    return "landlord";
  }
}

export function setRole(r: Role): void {
  try {
    localStorage.setItem(ROLE_KEY, r);
  } catch {
    /* storage unavailable */
  }
}

/** Export a turnover (including photos) as a JSON file for sharing between devices. */
export function exportTurnoverJson(t: Turnover): Blob {
  return new Blob([JSON.stringify({ schema: "leaselens.turnover.v1", turnover: t }, null, 2)], {
    type: "application/json",
  });
}

export async function importTurnoverJson(file: File): Promise<Turnover> {
  const parsed = JSON.parse(await file.text());
  const t = parsed?.turnover as Turnover | undefined;
  if (!t || typeof t.id !== "string" || !Array.isArray(t.rooms)) {
    throw new Error("Not a valid LeaseLens inspection file.");
  }
  await saveTurnover(t);
  return t;
}

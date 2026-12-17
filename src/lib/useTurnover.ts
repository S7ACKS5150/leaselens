import { useCallback, useEffect, useState } from "react";
import type { Turnover } from "../types";
import { getTurnover, saveTurnover } from "./storage";
import { subscribeSyncStatus, syncTurnover } from "./supabaseSync";

export function useTurnover(id: string | undefined) {
  const [turnover, setTurnover] = useState<Turnover | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    if (!id) {
      setTurnover(null);
      return;
    }
    const reload = () => getTurnover(id).then((t) => alive && setTurnover(t ?? null));
    reload();
    // Pull the latest cloud copy (merged) when opening, then refresh when sync status changes.
    void syncTurnover(id).then(() => reload());
    const unsub = subscribeSyncStatus(() => void reload());
    return () => {
      alive = false;
      unsub();
    };
  }, [id]);

  const update = useCallback(async (fn: (t: Turnover) => Turnover | void) => {
    if (!id) return;
    const current = await getTurnover(id);
    if (!current) return;
    const draft = structuredClone(current);
    // Mutator callbacks edit the draft in place and return nothing.
    const next = fn(draft) ?? draft;
    await saveTurnover(next);
    setTurnover(structuredClone(next));
  }, [id]);

  return { turnover, update, setTurnover };
}

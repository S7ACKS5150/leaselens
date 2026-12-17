import { useCallback, useEffect, useState } from "react";
import type { Turnover } from "../types";
import { getTurnover, saveTurnover } from "./storage";

export function useTurnover(id: string | undefined) {
  const [turnover, setTurnover] = useState<Turnover | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    if (!id) {
      setTurnover(null);
      return;
    }
    getTurnover(id).then((t) => alive && setTurnover(t ?? null));
    return () => {
      alive = false;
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

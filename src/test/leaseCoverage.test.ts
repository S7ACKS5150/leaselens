import { describe, expect, it } from "vitest";
import { leaseCoverage } from "../lib/archive";
import type { Turnover } from "../types";

const now = new Date("2026-12-30T00:00:00.000Z");
const future = "2031-12-30T00:00:00.000Z";
const past = "2026-01-01T00:00:00.000Z";

function t(p: Partial<Turnover> & { id: string }): Turnover {
  return {
    kind: "move-in",
    linkedMoveInId: null,
    archivedUntilUtc: null,
    paidPlan: null,
    ...p,
  } as Turnover;
}

describe("Full Lease Pack coverage on the client", () => {
  const moveIn = t({ id: "mi", kind: "move-in", archivedUntilUtc: future, paidPlan: "lease" });

  it("covers a later move-out linked to a lease-paid move-in", () => {
    const moveOut = t({ id: "mo", kind: "move-out", linkedMoveInId: "mi" });
    const cov = leaseCoverage(moveOut, [moveIn, moveOut], now);
    expect(cov).toEqual({ covered: true, archivedUntilUtc: future, viaLinkedLeasePack: true });
  });

  it("covers a move-in whose linked move-out carries the lease pack (reverse)", () => {
    const mi = t({ id: "mi2", kind: "move-in" });
    const mo = t({ id: "mo2", kind: "move-out", linkedMoveInId: "mi2", archivedUntilUtc: future, paidPlan: "lease" });
    expect(leaseCoverage(mi, [mi, mo], now).covered).toBe(true);
  });

  it("does not cover an unlinked move-out, a single-turnover payment, or an expired lease pack", () => {
    const unlinked = t({ id: "mo3", kind: "move-out" });
    expect(leaseCoverage(unlinked, [moveIn, unlinked], now).covered).toBe(false);
    const single = t({ id: "mi4", archivedUntilUtc: future, paidPlan: "turnover" });
    const mo4 = t({ id: "mo4", kind: "move-out", linkedMoveInId: "mi4" });
    expect(leaseCoverage(mo4, [single, mo4], now).covered).toBe(false);
    const expired = t({ id: "mi5", archivedUntilUtc: past, paidPlan: "lease" });
    const mo5 = t({ id: "mo5", kind: "move-out", linkedMoveInId: "mi5" });
    expect(leaseCoverage(mo5, [expired, mo5], now).covered).toBe(false);
  });

  it("reports a directly archived report as covered on its own", () => {
    const own = t({ id: "x", archivedUntilUtc: future, paidPlan: "turnover" });
    expect(leaseCoverage(own, [own], now)).toEqual({ covered: true, archivedUntilUtc: future, viaLinkedLeasePack: false });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPilotOrg,
  pilotCounterLabel,
  readPilotOrg,
  savePilotOrg,
  signupPilotOrg,
  updatePilotRemaining,
  type PilotOrg,
} from "../lib/pilot";
import { __setSupabaseClientForTests } from "../lib/supabaseSync";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
}

afterEach(() => {
  __setSupabaseClientForTests(undefined);
});

describe("PMC 10-turnover pilot", () => {
  it("stores, updates, formats and clears pilot org state", () => {
    const store = memStorage();
    const org: PilotOrg = {
      orgCode: "PMC-1234ABCD",
      companyName: "Peak PM",
      unitsManaged: 24,
      freeTurnoversRemaining: 10,
      totalFreeTurnovers: 10,
    };
    savePilotOrg(org, store);
    expect(readPilotOrg(store)).toEqual({ ...org, subscriptionStatus: null, archivedUntilUtc: null });
    expect(pilotCounterLabel(org)).toBe("10 of 10 free inspections left");

    const updated = updatePilotRemaining("pmc-1234abcd", 7, store);
    expect(updated?.freeTurnoversRemaining).toBe(7);
    expect(pilotCounterLabel(updated!)).toBe("7 of 10 free inspections left");

    clearPilotOrg(store);
    expect(readPilotOrg(store)).toBeNull();
  });

  it("validates input and calls ll_pilot_signup RPC", async () => {
    const rpc = vi.fn().mockImplementation((fn: string) => {
      if (fn === "ll_pilot_signup") {
        return Promise.resolve({
          data: {
            org_code: "PMC-AAAABBBB",
            company_name: "Summit Rentals",
            units_managed: 15,
            free_turnovers_remaining: 10,
            total_free_turnovers: 10,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: true, error: null });
    });
    __setSupabaseClientForTests({ rpc } as never);

    await expect(signupPilotOrg({ companyName: "A", unitsManaged: 5 })).rejects.toThrow(/2–120/);
    await expect(signupPilotOrg({ companyName: "Summit", unitsManaged: 0 })).rejects.toThrow(/units/i);

    const created = await signupPilotOrg({
      companyName: "Summit Rentals",
      unitsManaged: 15,
      workEmail: "ops@summit.example",
    });
    expect(created.orgCode).toBe("PMC-AAAABBBB");
    expect(created.freeTurnoversRemaining).toBe(10);
    expect(rpc).toHaveBeenCalledWith("ll_pilot_signup", {
      p_company_name: "Summit Rentals",
      p_units_managed: 15,
      p_work_email: "ops@summit.example",
    });
  });
});

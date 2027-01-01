import { afterEach, describe, expect, it, vi } from "vitest";
import {
  archiveBadgeLabel,
  fetchTurnoverArchiveStatus,
  formatArchiveDate,
  isTurnoverArchived,
  listOrgArchivedTurnovers,
} from "../lib/archive";
import { __setSupabaseClientForTests, mergeTurnovers } from "../lib/supabaseSync";
import { isActivePortfolioOrg } from "../lib/pilot";
import type { Turnover } from "../types";

afterEach(() => {
  __setSupabaseClientForTests(undefined);
});

describe("server-verified cloud archive gating", () => {
  it("evaluates archive expiration and formats badge label", () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    expect(isTurnoverArchived(null, now)).toBe(false);
    expect(isTurnoverArchived({ archivedUntilUtc: null }, now)).toBe(false);
    expect(isTurnoverArchived({ archivedUntilUtc: "2026-12-29T00:00:00.000Z" }, now)).toBe(false);
    expect(isTurnoverArchived({ archivedUntilUtc: "2031-12-30T00:00:00.000Z" }, now)).toBe(true);
    expect(formatArchiveDate("2031-12-30T00:00:00.000Z")).toBe("Dec 30, 2031");
    expect(archiveBadgeLabel("2031-12-30T00:00:00.000Z")).toBe("Backed up until Dec 30, 2031");
  });

  it("checks active Portfolio subscription status strictly from server field", () => {
    expect(isActivePortfolioOrg(null)).toBe(false);
    expect(
      isActivePortfolioOrg({
        orgCode: "PMC-12345678",
        companyName: "Acme",
        unitsManaged: 20,
        freeTurnoversRemaining: 0,
        totalFreeTurnovers: 10,
        subscriptionStatus: null,
      }),
    ).toBe(false);
    expect(
      isActivePortfolioOrg({
        orgCode: "PMC-12345678",
        companyName: "Acme",
        unitsManaged: 20,
        freeTurnoversRemaining: 0,
        totalFreeTurnovers: 10,
        subscriptionStatus: "active",
      }),
    ).toBe(true);
  });

  it("queries org archive list and single-turnover archive status via RPCs", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "ll_list_org_archived_turnovers") {
        return {
          data: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              invite_code: "ARCH1234",
              kind: "move-in",
              property_address: "500 Archive Ln",
              unit: "3B",
              sealed_at: "2026-12-30T01:00:00.000Z",
              archived_until: "2031-12-30T01:00:00.000Z",
              paid_plan: "portfolio",
              photo_count: 6,
              created_at: "2026-12-30T00:00:00.000Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "ll_get_archive_status") {
        return {
          data: {
            id: "11111111-1111-4111-8111-111111111111",
            invite_code: "ARCH1234",
            archived_until: "2031-12-30T01:00:00.000Z",
            paid_plan: "turnover",
            paid_verified_at: "2026-12-30T01:05:00.000Z",
            is_archived: true,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });
    __setSupabaseClientForTests({ rpc } as never);

    const list = await listOrgArchivedTurnovers("pmc-12345678");
    expect(list).toHaveLength(1);
    expect(list[0].inviteCode).toBe("ARCH1234");
    expect(list[0].photoCount).toBe(6);

    const st = await fetchTurnoverArchiveStatus("11111111-1111-4111-8111-111111111111", "arch1234");
    expect(st?.isArchived).toBe(true);
    expect(st?.paidPlan).toBe("turnover");
  });

  it("preserves server-verified archivedUntilUtc when merging into a sealed local turnover", () => {
    const base: Turnover = {
      id: "t-sealed",
      inviteCode: "SEAL1234",
      kind: "move-in",
      createdBy: "landlord",
      propertyAddress: "10 Elm St",
      unit: "",
      stateCode: "CO",
      leaseStart: "",
      leaseEnd: "",
      landlordName: "L",
      landlordEmail: "",
      tenantName: "T",
      tenantEmail: "",
      linkedMoveInId: null,
      rooms: [],
      signatures: [],
      seal: { reportSha256: "a".repeat(64), sealedAtUtc: "2026-12-30T00:00:00.000Z" },
      createdAtUtc: "2026-12-30T00:00:00.000Z",
      updatedAtUtc: "2026-12-30T00:00:00.000Z",
    };
    const cloud: Turnover = {
      ...base,
      archivedUntilUtc: "2031-12-30T00:00:00.000Z",
      paidPlan: "turnover",
      paidVerifiedAtUtc: "2026-12-30T00:05:00.000Z",
    };
    const merged = mergeTurnovers(base, cloud);
    expect(merged.archivedUntilUtc).toBe("2031-12-30T00:00:00.000Z");
    expect(merged.paidPlan).toBe("turnover");
    expect(merged.seal).toEqual(base.seal);
  });
});

import { describe, expect, it } from "vitest";
import { buildInviteLink, decodeInvite, inviteeRoleFor } from "../lib/invite";
import type { Turnover } from "../types";

function makeTurnover(createdBy: "landlord" | "tenant"): Turnover {
  return {
    id: "join-test-1",
    inviteCode: "JOIN2026",
    kind: "move-in",
    createdBy,
    propertyAddress: "42 Oak St",
    unit: "2A",
    stateCode: "CO",
    leaseStart: "2026-03-01",
    leaseEnd: "2027-02-28",
    landlordName: "Pat Landlord",
    landlordEmail: "",
    tenantName: "Sam Renter",
    tenantEmail: "",
    linkedMoveInId: null,
    rooms: [{ id: "r1", name: "Living Room", custom: false, photos: [] }],
    signatures: [],
    seal: null,
    createdAtUtc: "2026-03-01T10:00:00.000Z",
    updatedAtUtc: "2026-03-01T10:00:00.000Z",
  };
}

describe("invite role defaulting on /join", () => {
  it("defaults invitee role to the opposite of the inviter's role", () => {
    expect(inviteeRoleFor("landlord")).toBe("tenant");
    expect(inviteeRoleFor("tenant")).toBe("landlord");
  });

  it("decodes landlord invite -> renter role and renter invite -> landlord role", () => {
    const landlordLink = buildInviteLink(makeTurnover("landlord"), "https://leaselens.leaselens-app.workers.dev");
    const d1 = new URL(landlordLink).searchParams.get("d")!;
    const p1 = decodeInvite(d1)!;
    expect(p1.from).toBe("landlord");
    expect(inviteeRoleFor(p1.from)).toBe("tenant");

    const tenantLink = buildInviteLink(makeTurnover("tenant"), "https://leaselens.leaselens-app.workers.dev");
    const d2 = new URL(tenantLink).searchParams.get("d")!;
    const p2 = decodeInvite(d2)!;
    expect(p2.from).toBe("tenant");
    expect(inviteeRoleFor(p2.from)).toBe("landlord");
  });
});

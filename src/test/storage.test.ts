import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { findByInviteCode, getTurnover, listTurnovers, saveTurnover } from "../lib/storage";
import { decodeInvite, encodeInvite } from "../lib/invite";
import type { Turnover } from "../types";

function make(id: string, code: string): Turnover {
  return {
    id, inviteCode: code, kind: "move-out", createdBy: "tenant", propertyAddress: "5 Oak St", unit: "", stateCode: "CA",
    leaseStart: "", leaseEnd: "", landlordName: "L", landlordEmail: "", tenantName: "T", tenantEmail: "",
    linkedMoveInId: null, rooms: [{ id: "r", name: "Kitchen", custom: false, photos: [] }], signatures: [], seal: null,
    createdAtUtc: "2026-01-01T00:00:00.000Z", updatedAtUtc: "2026-01-01T00:00:00.000Z",
  };
}

describe("local persistence + invites", () => {
  it("saves, loads and finds turnovers by invite code", async () => {
    await saveTurnover(make("a", "AAAA1111"));
    await saveTurnover(make("b", "BBBB2222"));
    expect((await getTurnover("a"))?.propertyAddress).toBe("5 Oak St");
    expect((await listTurnovers()).length).toBeGreaterThanOrEqual(2);
    expect((await findByInviteCode("bbbb2222"))?.id).toBe("b");
  });

  it("round-trips invite payloads through unicode-safe base64url", () => {
    const t = make("c", "CCCC3333");
    t.propertyAddress = "12 Café Straße #4";
    const enc = encodeInvite(t);
    expect(enc).not.toMatch(/[+/=]/);
    const p = decodeInvite(enc);
    expect(p?.address).toBe("12 Café Straße #4");
    expect(p?.rooms).toEqual(["Kitchen"]);
    expect(decodeInvite("!!!not-valid")).toBeNull();
  });
});

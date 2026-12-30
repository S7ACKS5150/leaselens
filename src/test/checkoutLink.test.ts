import { describe, expect, it } from "vitest";
import { checkoutTarget, isTurnoverId, PORTFOLIO_SETUP_PATH, pricingReturnPath } from "../lib/checkoutLink";
import { buildCheckoutUrl, paymentLinks } from "../lib/billing";

const TID = "62ad1756-80a1-4a08-aa41-b902664aae41";

describe("pricing checkout linking", () => {
  it("never links a one-time plan straight to Stripe without a report reference", () => {
    for (const planId of ["turnover", "lease"] as const) {
      expect(checkoutTarget({ planId, turnoverParam: null, pilotOrgCode: null, hasCheckoutUrl: true })).toEqual({ kind: "pick-report" });
      expect(checkoutTarget({ planId, turnoverParam: "", pilotOrgCode: "PMC-1234", hasCheckoutUrl: true })).toEqual({ kind: "pick-report" });
      expect(checkoutTarget({ planId, turnoverParam: "not-a-uuid", pilotOrgCode: null, hasCheckoutUrl: true })).toEqual({ kind: "pick-report" });
    }
  });

  it("keeps the in-report flow: ?turnover=<id> checks out with to_<id>", () => {
    const t = checkoutTarget({ planId: "lease", turnoverParam: TID, pilotOrgCode: null, hasCheckoutUrl: true });
    expect(t).toEqual({ kind: "checkout", refId: "to_" + TID });
    if (t.kind === "checkout") {
      const url = new URL(buildCheckoutUrl(paymentLinks({}).lease, t.refId));
      expect(url.searchParams.get("client_reference_id")).toBe("to_" + TID);
    }
  });

  it("does not offer to sell a report that is already archived or covered by a lease pack", () => {
    expect(
      checkoutTarget({ planId: "turnover", turnoverParam: TID, pilotOrgCode: null, turnoverCovered: true, hasCheckoutUrl: true }),
    ).toEqual({ kind: "covered" });
  });

  it("routes Portfolio without a pilot org to organization setup, and checks out with org_<code> when one exists", () => {
    expect(checkoutTarget({ planId: "portfolio", turnoverParam: null, pilotOrgCode: null, hasCheckoutUrl: true })).toEqual({ kind: "setup-org" });
    expect(checkoutTarget({ planId: "portfolio", turnoverParam: TID, pilotOrgCode: "  ", hasCheckoutUrl: true })).toEqual({ kind: "setup-org" });
    expect(PORTFOLIO_SETUP_PATH).toBe("/pilot?subscribe=1");
    const t = checkoutTarget({ planId: "portfolio", turnoverParam: null, pilotOrgCode: "PMC-ABCD1234", hasCheckoutUrl: true });
    expect(t).toEqual({ kind: "checkout", refId: "org_PMC-ABCD1234" });
    if (t.kind === "checkout") {
      expect(new URL(buildCheckoutUrl(paymentLinks({}).portfolio, t.refId)).searchParams.get("client_reference_id")).toBe("org_PMC-ABCD1234");
    }
  });

  it("builds the return path from /new back to Pricing with the new report attached", () => {
    expect(pricingReturnPath(TID, "lease")).toBe("/pricing?turnover=" + TID + "&plan=lease");
    expect(pricingReturnPath(TID, "turnover")).toBe("/pricing?turnover=" + TID + "&plan=turnover");
    expect(pricingReturnPath(TID, "bogus")).toBe("/pricing?turnover=" + TID + "&plan=turnover");
    expect(isTurnoverId(TID)).toBe(true);
    expect(isTurnoverId("123")).toBe(false);
  });
});

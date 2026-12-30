import { describe, expect, it } from "vitest";
import { STATE_DEPOSIT_RULES } from "../data/stateDepositRules";

const rule = (code: string) => STATE_DEPOSIT_RULES.find((s) => s.code === code)!;
const all = (code: string) => [rule(code).clockStarts, rule(code).penalty, ...rule(code).notes].join(" ");

describe("state deposit rule corrections", () => {
  it("California: actual damages plus up to twice the security; 14-day receipt requests; final receipts timing", () => {
    expect(rule("CA").penalty).toContain("actual damages plus up to twice the amount of the security");
    expect(all("CA")).toContain("request copies of the receipts within 14 days");
    expect(all("CA")).toContain("14 days after completing the repair or receiving the documentation");
    expect(all("CA")).not.toContain("14 days of getting them");
  });
  it("Texas: presumption covers failing to return OR to itemize; references § 92.107", () => {
    expect(rule("TX").penalty).toContain("fail either to return the deposit or to provide the written description and itemization");
    expect(rule("TX").penalty).toContain("§ 92.107");
  });
  it("Colorado: treble damages need the 7-day demand; two-month cap", () => {
    expect(rule("CO").penalty).toContain("7-day written demand");
    expect(rule("CO").penalty).not.toContain("including a missed deadline");
    expect(rule("CO").notes.join(" ")).toContain("two months");
  });
  it("Arkansas and Virginia penalties are filled in", () => {
    expect(rule("AR").penalty).toContain("§ 18-16-306");
    expect(rule("VA").penalty).toContain("willfully fails to comply");
  });
  it("Georgia uses the § 44-7-35 standard", () => {
    expect(rule("GA").penalty).toContain("bona fide error");
    expect(rule("GA").penalty).not.toContain("Bad-faith");
  });
  it("Indiana cites § 32-31-3-15", () => {
    expect(all("IN")).toContain("32-31-3-15");
    expect(all("IN")).not.toContain("32-31-3-14");
  });
  it("Kentucky forfeiture requires both failures and notes local adoption", () => {
    expect(rule("KY").penalty).toContain("Both failures are required");
    expect(rule("KY").penalty).not.toMatch(/account or the damage lists/);
    expect(rule("KY").notes.join(" ")).toContain("KRS 383.500");
  });
  it("Idaho has no attorney-fee rule", () => {
    expect(rule("ID").penalty).toContain("does not provide attorney fees");
    expect(rule("ID").penalty).not.toContain("winner gets attorney fees");
  });
  it("DC penalty: treble damages for bad-faith withholding", () => {
    expect(rule("DC").penalty).toContain("14 DCMR § 309.5");
  });
  it("Alabama, Alaska, Arizona penalties and Alabama mailing note", () => {
    expect(rule("AL").penalty).toContain("Failing to mail the timely refund or accounting");
    expect(rule("AL").notes.join(" ")).toContain("forfeited after 90 days");
    expect(rule("AK").penalty).toContain("willful failure");
    expect(rule("AZ").penalty).toContain("money due plus twice");
  });
  it("Illinois clock and penalty", () => {
    expect(rule("IL").clockStarts).toContain("later of the tenant vacating");
    expect(rule("IL").penalty).toContain("bad-faith refusal or failure to return");
  });
  it("Missouri, Ohio, Oklahoma penalties", () => {
    expect(rule("MO").penalty).not.toContain("up to twice");
    expect(rule("OH").penalty).toContain("forwarding address in writing");
    expect(rule("OK").penalty).toContain("§ 115(E)");
  });
  it("Utah requires the statutory notice first", () => {
    expect(rule("UT").penalty).toContain("statutory notice");
  });
  it("Vermont, Washington, West Virginia, Wisconsin clocks and penalties", () => {
    expect(rule("VT").clockStarts).toContain("discovers the tenant vacated or abandoned");
    expect(rule("VT").notes.join(" ")).toContain("not intended as a primary residence");
    expect(rule("WA").clockStarts).toContain("abandon");
    expect(rule("WA").penalty).toContain("beyond the landlord's control");
    expect(rule("WV").clockStarts).toContain("occupation of the premises by a subsequent tenant");
    expect(rule("WV").penalty).toContain("not in good faith");
    expect(rule("WI").clockStarts).toContain("rerented early");
    expect(rule("WI").penalty).toContain("100.20(5)");
  });
  it("Wyoming and Tennessee", () => {
    expect(rule("WY").penalty).toContain("unreasonably fails");
    expect(rule("TN").notes.join(" ")).toContain("more than 75,000");
  });
});

import { describe, expect, it } from "vitest";
import { DEPOSIT_RULES_DISCLAIMER, STATE_DEPOSIT_RULES, findStateRule, stateSlug } from "../data/stateDepositRules";

const ALL_CODES = [
  "AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI",
  "MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY",
];

describe("50-state + DC deposit dataset", () => {
  it("covers all 50 states plus DC exactly once", () => {
    expect(STATE_DEPOSIT_RULES).toHaveLength(51);
    const codes = STATE_DEPOSIT_RULES.map((s) => s.code).sort();
    expect(codes).toEqual([...ALL_CODES].sort());
    expect(new Set(STATE_DEPOSIT_RULES.map((s) => s.name)).size).toBe(51);
  });

  it("has required fields for every entry", () => {
    for (const s of STATE_DEPOSIT_RULES) {
      expect(s.name.length).toBeGreaterThan(1);
      expect(s.returnDeadline.length).toBeGreaterThan(0);
      expect(s.clockStarts.length).toBeGreaterThan(0);
      expect(s.statute.length).toBeGreaterThan(0);
    }
  });

  it("searches by name and code", () => {
    expect(findStateRule("texas").map((s) => s.code)).toEqual(["TX"]);
    expect(findStateRule("tx").map((s) => s.code)).toEqual(["TX"]);
    expect(findStateRule("")).toHaveLength(51);
  });

  it("produces unique URL slugs and carries the not-legal-advice disclaimer", () => {
    expect(new Set(STATE_DEPOSIT_RULES.map(stateSlug)).size).toBe(51);
    expect(DEPOSIT_RULES_DISCLAIMER.toLowerCase()).toContain("not legal advice");
  });
});

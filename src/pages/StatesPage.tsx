import { useState } from "react";
import { DEPOSIT_RULES_DISCLAIMER, findStateRule, stateSlug } from "../data/stateDepositRules";

export function StatesPage() {
  const [q, setQ] = useState("");
  const results = findStateRule(q);
  return (
    <div className="stack">
      <h1>Security deposit return deadlines</h1>
      <p className="muted small">All 50 states + DC. {DEPOSIT_RULES_DISCLAIMER}</p>
      <a href="/security-deposits" className="link">Read the full security deposit guides for every state →</a>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search state or code (e.g. Texas or TX)"
        aria-label="Search states"
      />
      <div className="muted small">{results.length} result{results.length === 1 ? "" : "s"}</div>
      <div className="stack">
        {results.map((s) => (
          <a key={s.code} href={`/security-deposits/${stateSlug(s)}`} className="card list-item row between">
            <div>
              <strong>{s.name}</strong>
              <div className="muted small">{s.statute}</div>
            </div>
            <span className="badge draft">{s.returnDeadline}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

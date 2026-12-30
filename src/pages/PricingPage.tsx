import { useState } from "react";
import { Link } from "react-router-dom";
import {
  clampUnits,
  formatUsd,
  getPlans,
  planName,
  portfolioMonthlyCents,
  PORTFOLIO_MAX_UNITS,
  PORTFOLIO_MIN_UNITS,
  readStoredPlan,
} from "../lib/billing";

export function PricingPage() {
  const plans = getPlans();
  const [units, setUnits] = useState(10);
  const stored = readStoredPlan();

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Pricing</h1>
        <p>Simple flat fees for certified move-in and move-out condition reports.</p>
        <p className="muted small">
          Flat fees are billed outside security deposits. LeaseLens never holds or deducts from security deposit funds.
        </p>
        {stored && (
          <p className="small">
            <span className="badge plan">Current plan: {planName(stored.plan)}</span>
          </p>
        )}
      </section>

      {plans.map((p) => (
        <section key={p.id} className={`card stack plan-card ${p.highlight ? "featured" : ""}`}>
          <div className="row between">
            <h2>{p.name}</h2>
            {p.highlight && <span className="badge best">{p.highlight}</span>}
            {p.id === "free" && <span className="badge draft">No card required</span>}
          </div>
          <div className="row price-row">
            <span className="price">{p.priceLabel}</span>
            <span className="muted small">{p.cadence}</span>
          </div>
          <p className="small">{p.description}</p>
          <ul className="plan-features small">
            {p.features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>

          {p.id === "portfolio" && (
            <div className="estimator stack">
              <label className="field" htmlFor="units">
                Units in your portfolio
                <input
                  id="units"
                  type="number"
                  inputMode="numeric"
                  min={PORTFOLIO_MIN_UNITS}
                  max={PORTFOLIO_MAX_UNITS}
                  value={units}
                  onChange={(e) => setUnits(clampUnits(Number(e.target.value)))}
                />
              </label>
              <input
                type="range"
                aria-label="Unit count slider"
                min={PORTFOLIO_MIN_UNITS}
                max={100}
                value={Math.min(units, 100)}
                onChange={(e) => setUnits(clampUnits(Number(e.target.value)))}
              />
              <div className="row between">
                <span className="muted small">
                  {clampUnits(units)} unit{clampUnits(units) === 1 ? "" : "s"} × $3.22/mo
                </span>
                <strong className="estimate">{formatUsd(portfolioMonthlyCents(units))}/mo</strong>
              </div>
              <p className="muted small">Estimate only — set your exact unit count on the Stripe checkout page (1–500).</p>
            </div>
          )}

          {p.id === "free" ? (
            <Link to="/new" className="btn block">
              Start free move-in inspection
            </Link>
          ) : p.checkoutUrl ? (
            <a
              href={p.checkoutUrl}
              className={`btn block ${p.highlight ? "primary" : ""}`}
              rel="noopener"
            >
              {p.id === "portfolio" ? "Subscribe — Portfolio Plan" : `Buy — ${p.priceLabel}`}
            </a>
          ) : (
            <button className="btn block" disabled>
              Checkout coming soon
            </button>
          )}
        </section>
      ))}

      <section className="card small">
        <strong>Security deposit laws by state</strong>
        <p className="muted">
          Plain-English guides for all 50 states and DC: deposit limits, return deadlines, deductions, and penalties.{" "}
          <a href="/security-deposits">Browse the state guides →</a>
        </p>
      </section>

      <section className="card muted small">
        Payments are processed securely by Stripe. Prices in USD. Promo codes can be entered at checkout.
      </section>
    </div>
  );
}

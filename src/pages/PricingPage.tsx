import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  buildCheckoutUrl,
  clampUnits,
  formatUsd,
  getPlans,
  portfolioMonthlyCents,
  PORTFOLIO_MAX_UNITS,
  PORTFOLIO_MIN_UNITS,
} from "../lib/billing";
import { trackEvent } from "../lib/analytics";
import { isActivePortfolioOrg, pilotCounterLabel, readPilotOrg } from "../lib/pilot";

export function PricingPage() {
  const plans = getPlans();
  const [params] = useSearchParams();
  const [units, setUnits] = useState(10);
  const pilot = readPilotOrg();
  const portfolioActive = isActivePortfolioOrg(pilot);
  const turnoverParam = params.get("turnover");

  useEffect(() => {
    void trackEvent("pricing_viewed");
  }, []);

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Pricing</h1>
        <p>Simple flat fees for certified move-in and move-out condition reports.</p>
        <p className="muted small">
          Flat fees are billed outside security deposits. LeaseLens never holds or deducts from security deposit funds.
        </p>
        {portfolioActive && pilot && (
          <p className="small">
            <span className="badge plan">Verified Portfolio Plan active ({pilot.companyName})</span>
          </p>
        )}
      </section>

      <section className="card stack">
        <div className="row between">
          <strong>Property managers &amp; multi-unit landlords</strong>
          {pilot && <span className="badge plan">{pilotCounterLabel(pilot)}</span>}
        </div>
        <p className="muted small">
          Try 10 unit turnovers free before subscribing to the Portfolio Plan — no credit card or password required.
        </p>
        <Link to="/pilot" className="btn block">
          {pilot ? "View your PMC 10-turnover pilot →" : "Start PMC 10-turnover free pilot →"}
        </Link>
      </section>

      {plans.map((p) => {
        const refId =
          p.id === "portfolio"
            ? pilot
              ? `org_${pilot.orgCode}`
              : null
            : turnoverParam
              ? `to_${turnoverParam}`
              : null;
        const href = p.checkoutUrl ? buildCheckoutUrl(p.checkoutUrl, refId) : undefined;

        return (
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
            ) : href ? (
              <a
                href={href}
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
        );
      })}

      <section className="card small">
        <strong>Security deposit laws by state</strong>
        <p className="muted">
          Plain-English guides for all 50 states and DC: deposit limits, return deadlines, deductions, and penalties.{" "}
          <a href="/security-deposits">Browse the state guides →</a>
        </p>
      </section>

      <section className="card small">
        <strong>Already have an archived report?</strong>
        <p className="muted">
          View your verified archive expiration dates or restore reports on another device.{" "}
          <Link to="/archive">Open Cloud Archive →</Link>
        </p>
      </section>

      <section className="card muted small">
        Payments are processed securely by Stripe and verified server-side via webhook. Prices in USD. Promo codes can
        be entered at checkout. Free users' on-device data is never deleted or expired.
      </section>
    </div>
  );
}

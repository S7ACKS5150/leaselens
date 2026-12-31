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
  type PaidPlanId,
} from "../lib/billing";
import { trackEvent } from "../lib/analytics";
import { isActivePortfolioOrg, pilotCounterLabel, readPilotOrg } from "../lib/pilot";
import { listTurnovers } from "../lib/storage";
import { syncTurnover } from "../lib/supabaseSync";
import { archiveBadgeLabel, leaseCoverage } from "../lib/archive";
import { checkoutTarget, PORTFOLIO_SETUP_PATH } from "../lib/checkoutLink";
import { kindLabel, type Turnover } from "../types";

type OneTimePlan = "turnover" | "lease";

export function PricingPage() {
  const plans = getPlans();
  const [params] = useSearchParams();
  const [units, setUnits] = useState(10);
  const pilot = readPilotOrg();
  const portfolioActive = isActivePortfolioOrg(pilot);
  const turnoverParam = params.get("turnover");
  const planParam = params.get("plan");

  const [reports, setReports] = useState<Turnover[] | null>(null);
  const [picking, setPicking] = useState<OneTimePlan | null>(
    planParam === "lease" || planParam === "turnover" ? planParam : null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void trackEvent("pricing_viewed");
  }, []);

  useEffect(() => {
    let alive = true;
    listTurnovers().then((all) => alive && setReports(all));
    return () => {
      alive = false;
    };
  }, []);

  const all = reports ?? [];
  const paramReport = turnoverParam ? all.find((t) => t.id === turnoverParam) : undefined;
  const paramCoverage = paramReport ? leaseCoverage(paramReport, all) : null;

  /** Sync the chosen report to the cloud first, then go to Stripe with its reference. */
  const checkoutForReport = async (checkoutUrl: string, report: Turnover) => {
    setError("");
    setBusyId(report.id);
    try {
      const res = await syncTurnover(report.id);
      if (res.status.state !== "synced") {
        setError(
          res.status.state === "offline" || res.status.state === "local-only"
            ? "This report couldn't be saved to the cloud because you're offline or cloud sync is unavailable. Checkout is paused so your payment can be linked to the report. Reconnect and try again."
            : `This report couldn't be saved to the cloud (${res.status.detail ?? "sync error"}). Checkout is paused so your payment can be linked to the report. Please try again.`,
        );
        return;
      }
      const fresh = (await listTurnovers()) ?? [];
      const current = fresh.find((t) => t.id === report.id) ?? report;
      if (leaseCoverage(current, fresh).covered) {
        setReports(fresh);
        setError("This report is already archived in the cloud, so there's nothing to buy for it.");
        return;
      }
      window.location.assign(buildCheckoutUrl(checkoutUrl, `to_${report.id}`));
    } finally {
      setBusyId(null);
    }
  };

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
        {paramReport && (
          <p className="small">
            Archiving: <strong>{kindLabel(paramReport.kind)}</strong> · {paramReport.propertyAddress}
            {paramReport.unit ? ` · Unit ${paramReport.unit}` : ""}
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
        const target = checkoutTarget({
          planId: p.id,
          turnoverParam,
          pilotOrgCode: pilot?.orgCode ?? null,
          turnoverCovered: Boolean(paramCoverage?.covered),
          hasCheckoutUrl: Boolean(p.checkoutUrl),
        });
        const oneTime = p.id === "turnover" || p.id === "lease" ? (p.id as OneTimePlan) : null;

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
            ) : target.kind === "checkout" && p.checkoutUrl && oneTime ? (
              <div className="stack small">
                {reports === null ? (
                  <button type="button" className="btn block" disabled>
                    Loading report…
                  </button>
                ) : paramReport ? (
                  <button
                    type="button"
                    className={`btn block ${p.highlight ? "primary" : ""}`}
                    disabled={busyId !== null}
                    onClick={() => void checkoutForReport(p.checkoutUrl!, paramReport)}
                  >
                    {busyId === paramReport.id ? "Saving…" : `Buy — ${p.priceLabel}`}
                  </button>
                ) : (
                  <div className="stack small">
                    <span className="muted">
                      This report isn't saved on this device. Choose another report or open your report from Cloud Archive before buying.
                    </span>
                    <Link to="/pricing" className="btn block">
                      Choose a different report
                    </Link>
                    <Link to="/archive" className="btn block">
                      Open Cloud Archive
                    </Link>
                  </div>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            ) : target.kind === "checkout" && p.checkoutUrl ? (
              <a
                href={buildCheckoutUrl(p.checkoutUrl, target.refId)}
                className={`btn block ${p.highlight ? "primary" : ""}`}
                rel="noopener"
              >
                {p.id === "portfolio" ? "Subscribe — Portfolio Plan" : `Buy — ${p.priceLabel}`}
              </a>
            ) : target.kind === "covered" ? (
              <div className="stack small">
                <span className="badge plan">
                  {paramCoverage?.archivedUntilUtc
                    ? archiveBadgeLabel(paramCoverage.archivedUntilUtc)
                    : "Already archived"}
                </span>
                <span className="muted">
                  This report is already covered by the verified cloud archive
                  {paramCoverage?.viaLinkedLeasePack || paramReport?.paidPlan === "lease"
                    ? " (Full Lease Pack)"
                    : ""}
                  . No additional purchase is needed.
                </span>
                <Link to="/archive" className="btn block">
                  Open Cloud Archive →
                </Link>
              </div>
            ) : target.kind === "setup-org" ? (
              <div className="stack small">
                <Link to={PORTFOLIO_SETUP_PATH} className="btn primary block">
                  Set up your organization to subscribe →
                </Link>
                <span className="muted">
                  The Portfolio Plan is billed to your organization's org code. Create your free pilot organization (or
                  connect an existing org code) first, then subscribe — no card is needed to set it up.
                </span>
              </div>
            ) : target.kind === "pick-report" && oneTime && p.checkoutUrl ? (
              <div className="stack small">
                {picking === oneTime ? (
                  <ReportPicker
                    plan={oneTime}
                    priceLabel={p.priceLabel}
                    reports={reports}
                    all={all}
                    busyId={busyId}
                    error={error}
                    onPick={(r) => void checkoutForReport(p.checkoutUrl!, r)}
                    onCancel={() => {
                      setPicking(null);
                      setError("");
                    }}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      className={`btn block ${p.highlight ? "primary" : ""}`}
                      onClick={() => {
                        setPicking(oneTime);
                        setError("");
                      }}
                    >
                      Choose a report to buy — {p.priceLabel}
                    </button>
                    <span className="muted">
                      Pick the report this purchase archives, or create one first, so your payment is linked to it.
                    </span>
                  </>
                )}
              </div>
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

function ReportPicker(props: {
  plan: OneTimePlan;
  priceLabel: string;
  reports: Turnover[] | null;
  all: Turnover[];
  busyId: string | null;
  error: string;
  onPick: (r: Turnover) => void;
  onCancel: () => void;
}) {
  const { plan, reports, all } = props;
  const planName = plan === "lease" ? "Full Lease Pack" : "Single Turnover Report";
  return (
    <div className="stack" aria-label={`Choose a report for the ${planName}`}>
      <strong>Which report is this {planName} for?</strong>
      <span className="muted">
        {plan === "lease"
          ? "The Full Lease Pack archives the move-in and the linked move-out for one lease, including a move-out you create later."
          : "The Single Turnover Report archives one move-in or move-out."}{" "}
        We'll save the report to the cloud before opening Stripe checkout.
      </span>
      {reports === null ? (
        <span className="muted">Loading reports on this phone…</span>
      ) : reports.length === 0 ? (
        <span className="muted">No reports on this phone yet.</span>
      ) : (
        <div className="stack">
          {reports.map((r) => {
            const cov = leaseCoverage(r, all);
            return (
              <div key={r.id} className="card row between small">
                <div>
                  <strong>
                    {kindLabel(r.kind)} · {r.propertyAddress}
                    {r.unit ? ` · Unit ${r.unit}` : ""}
                  </strong>
                  <div className="muted">
                    Code {r.inviteCode}
                    {cov.covered && cov.archivedUntilUtc ? ` · ${archiveBadgeLabel(cov.archivedUntilUtc)}` : ""}
                  </div>
                </div>
                {cov.covered ? (
                  <span className="badge plan">Archived</span>
                ) : (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={props.busyId !== null}
                    onClick={() => props.onPick(r)}
                  >
                    {props.busyId === r.id ? "Saving…" : `Buy ${props.priceLabel}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {props.error && (
        <p className="error" role="alert">
          {props.error}
        </p>
      )}
      <Link to={`/new?next=pricing&plan=${plan}`} className="btn block">
        Create a new report first →
      </Link>
      <button type="button" className="link muted" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  );
}

export type { PaidPlanId };

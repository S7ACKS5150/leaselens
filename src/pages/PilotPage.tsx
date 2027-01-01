import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  clearPilotOrg,
  isActivePortfolioOrg,
  PILOT_CHANGED_EVENT,
  pilotCounterLabel,
  readPilotOrg,
  refreshPilotOrg,
  signupPilotOrg,
  type PilotOrg,
} from "../lib/pilot";
import { buildCheckoutUrl, paymentLinks } from "../lib/billing";
import { useRole } from "../components/roleContext";
import { useDocumentTitle } from "../lib/siteConfig";

export function PilotPage() {
  useDocumentTitle(
    "10-Inspection Free Pilot — LeaseLens",
    "Landlords and property managers: try 10 move-in or move-out inspections free with no credit card or password.",
  );
  const { setRole } = useRole();
  const [params] = useSearchParams();
  const subscribeIntent = params.get("subscribe") === "1";
  const [org, setOrg] = useState<PilotOrg | null>(() => readPilotOrg());
  const [companyName, setCompanyName] = useState("");
  const [unitsManaged, setUnitsManaged] = useState("10");
  const [workEmail, setWorkEmail] = useState("");
  const [existingCode, setExistingCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const sync = () => setOrg(readPilotOrg());
    window.addEventListener(PILOT_CHANGED_EVENT, sync);
    const cur = readPilotOrg();
    if (cur) {
      void refreshPilotOrg(cur.orgCode).then((fresh) => {
        if (fresh) setOrg(fresh);
      });
    }
    return () => window.removeEventListener(PILOT_CHANGED_EVENT, sync);
  }, []);

  const onSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const created = await signupPilotOrg({
        companyName,
        unitsManaged: Number(unitsManaged),
        workEmail: workEmail.trim() || undefined,
      });
      setRole("landlord");
      setOrg(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start pilot.");
    } finally {
      setBusy(false);
    }
  };

  const onAttachCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const code = existingCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    try {
      const found = await refreshPilotOrg(code);
      if (!found) {
        setError("No pilot found with that team code.");
      } else {
        setRole("landlord");
        setOrg(found);
        setExistingCode("");
      }
    } finally {
      setBusy(false);
    }
  };

  const portfolioUrl = org
    ? buildCheckoutUrl(paymentLinks().portfolio, `org_${org.orgCode}`)
    : paymentLinks().portfolio;

  return (
    <div className="stack">
      <section className="hero card">
        <h1>10-Inspection Free Pilot</h1>
        <p>
          Try LeaseLens across <strong>10 real unit inspections free</strong> — guided mobile photos, tamper-evident photo
          fingerprints, signed by both sides, and shareable PDF reports. No credit card, no password.
        </p>
        <p className="muted small">
          LeaseLens never holds your security deposit money.
        </p>
      </section>

      {org ? (
        <section className="card stack">
          <div className="row between">
            <h2>{org.companyName}</h2>
            <span className={`badge ${isActivePortfolioOrg(org) || org.freeTurnoversRemaining > 0 ? "plan" : "best"}`}>
              {isActivePortfolioOrg(org) ? "Portfolio Plan active" : pilotCounterLabel(org)}
            </span>
          </div>
          <div className="small muted">
            Team code: <strong>{org.orgCode}</strong> · {org.unitsManaged} unit{org.unitsManaged === 1 ? "" : "s"} managed
          </div>
          <p className="small muted">
            Keep your team code handy to connect another phone on your team. Every new inspection you start under this team
            uses 1 of your 10 free pilot inspections.
          </p>

          {isActivePortfolioOrg(org) ? (
            <div className="stack">
              <Link to="/new" className="btn primary block">
                Start an Inspection (Unlimited · Backed up online) →
              </Link>
              <Link to="/archive" className="btn block">
                Open Saved Online Backup →
              </Link>
            </div>
          ) : org.freeTurnoversRemaining > 0 ? (
            <Link to="/new" className="btn primary block">
              Start a pilot inspection ({org.freeTurnoversRemaining} left) →
            </Link>
          ) : (
            <div className="stack">
              <div className="pilot-exhausted small">
                <strong>All 10 free pilot inspections used.</strong> Any inspection already underway stays accessible and can
                still be completed, signed, and locked. Upgrade to the Portfolio Plan for unlimited inspections.
              </div>
              <a href={portfolioUrl} className="btn primary block" rel="noopener">
                Upgrade — Portfolio Plan ($3.22/unit/month)
              </a>
            </div>
          )}

          {subscribeIntent && !isActivePortfolioOrg(org) && org.freeTurnoversRemaining > 0 && (
            <div className="stack">
              <p className="small muted">
                Subscribe to the Portfolio Plan for <strong>{org.companyName}</strong> (team code {org.orgCode}). Your
                subscription is linked to this team code.
              </p>
              <a href={portfolioUrl} className="btn primary block" rel="noopener">
                Subscribe — Portfolio Plan ($3.22/unit/month)
              </a>
            </div>
          )}

          <div className="row between small">
            <Link to="/pricing" className="link">
              See Prices
            </Link>
            <button
              type="button"
              className="link muted"
              onClick={() => {
                clearPilotOrg();
                setOrg(null);
              }}
            >
              Disconnect team code on this phone
            </button>
          </div>
        </section>
      ) : (
        <>
          <form className="card stack" onSubmit={onSignup}>
            <h2>Start your 10 free inspections</h2>
            <label className="field">
              Company or landlord name *
              <input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Front Range Property Management"
                required
                minLength={2}
                maxLength={120}
              />
            </label>
            <label className="field">
              Units managed *
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100000}
                value={unitsManaged}
                onChange={(e) => setUnitsManaged(e.target.value)}
                required
              />
            </label>
            <label className="field">
              Work email <span className="opt">(optional)</span>
              <input
                type="email"
                inputMode="email"
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                placeholder="ops@company.com"
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn primary block" disabled={busy}>
              {busy ? "Setting up pilot…" : "Activate 10 free inspections"}
            </button>
          </form>

          <form className="card stack" onSubmit={onAttachCode}>
            <strong className="small">Already have a team code?</strong>
            <div className="row">
              <input
                value={existingCode}
                onChange={(e) => setExistingCode(e.target.value.toUpperCase())}
                placeholder="PMC-XXXXXXXX"
                aria-label="Existing pilot org code"
              />
              <button type="submit" className="btn" disabled={busy || !existingCode.trim()}>
                Connect
              </button>
            </div>
          </form>
        </>
      )}

      <section className="card small">
        <strong>Single renter or 1-unit landlord?</strong>
        <p className="muted">
          You don't need a multi-unit pilot. Start your free first move-in inspection — no signup required.{" "}
          <Link to="/new">Start Move-In Inspection →</Link>
        </p>
      </section>
    </div>
  );
}

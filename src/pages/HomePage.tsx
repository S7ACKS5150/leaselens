import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deleteTurnover, importTurnoverJson, listTurnovers } from "../lib/storage";
import type { Turnover } from "../types";
import { kindLabel } from "../types";
import { formatUtc } from "../lib/ids";
import { useRole } from "../components/roleContext";
import { buildCheckoutUrl, paymentLinks } from "../lib/billing";
import { archiveBadgeLabel, leaseCoverage } from "../lib/archive";
import { isActivePortfolioOrg, PILOT_CHANGED_EVENT, pilotCounterLabel, readPilotOrg, refreshPilotOrg, type PilotOrg } from "../lib/pilot";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  NEUTRAL_EXPLANATION,
  RETENTION_RULE_LINE,
  TAMPER_EVIDENT_LINE,
  useDocumentTitle,
} from "../lib/siteConfig";

export function HomePage() {
  useDocumentTitle(DEFAULT_TITLE, DEFAULT_DESCRIPTION);
  const [items, setItems] = useState<Turnover[] | null>(null);
  const [pilot, setPilot] = useState<PilotOrg | null>(() => readPilotOrg());
  const { role, setRole } = useRole();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");

  const refresh = () => listTurnovers().then(setItems);
  useEffect(() => {
    refresh();
    const syncPilot = () => setPilot(readPilotOrg());
    window.addEventListener(PILOT_CHANGED_EVENT, syncPilot);
    const cur = readPilotOrg();
    if (cur) void refreshPilotOrg(cur.orgCode).then((f) => f && setPilot(f));
    return () => window.removeEventListener(PILOT_CHANGED_EVENT, syncPilot);
  }, []);

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const t = await importTurnoverJson(f);
      navigate(`/t/${t.id}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Import failed");
    }
  };

  return (
    <div className="stack">
      {/* 1. Headline + sub-headline + Renter/Landlord toggle */}
      <section className="hero card stack">
        <div className="role-inline" role="group" aria-label="Switch renter or landlord view">
          <button type="button" className={role === "tenant" ? "active" : ""} onClick={() => setRole("tenant")}>
            Renter
          </button>
          <button type="button" className={role === "landlord" ? "active" : ""} onClick={() => setRole("landlord")}>
            Landlord
          </button>
        </div>
        <h1>
          {role === "tenant"
            ? "Protect your security deposit — photo proof fingerprinted with the same technology that secures Bitcoin"
            : "Document your rental's condition — no deposit disputes"}
        </h1>
        <p>
          Take guided photos when you move in and move out. Both sides sign. You get a dated PDF report that shows
          exactly what condition the place was in.
        </p>

        {/* 2. Two big buttons + smaller Join with a Code */}
        <div className="stack">
          <Link to="/new?kind=move-in" className="btn primary block big">
            Start Move-In Inspection
          </Link>
          <Link to="/new?kind=move-out" className="btn amber block big">
            Start Move-Out Inspection
          </Link>
          <Link to="/join" className="btn block">
            Join with a Code
          </Link>
        </div>
      </section>

      {/* 3. How it works — 3 steps with icons */}
      <section className="card stack">
        <h2>How it works</h2>
        <ol className="steps-list">
          <li>
            <span className="step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </span>
            <div>
              <strong>1. Take guided room-by-room photos.</strong>
              <div className="muted small">Capture every room on your phone with dates, notes, and optional GPS.</div>
            </div>
          </li>
          <li>
            <span className="step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
            </span>
            <div>
              <strong>2. The other side reviews and signs.</strong>
              <div className="muted small">Share your invite code so both sides can review the photos and sign.</div>
            </div>
          </li>
          <li>
            <span className="step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
              </svg>
            </span>
            <div>
              <strong>3. Get your dated PDF report.</strong>
              <div className="muted small">Download a signed, tamper-evident PDF you can keep or share anytime.</div>
            </div>
          </li>
        </ol>
        <p className="muted small">{NEUTRAL_EXPLANATION}</p>
        <p className="muted small">{TAMPER_EVIDENT_LINE}</p>
        <details className="muted small">
          <summary>How it works / security</summary>
          <p>
            When you take a photo, your phone creates a unique digital fingerprint using SHA-256 (the same math that
            secures Bitcoin) — each photo gets a digital fingerprint so it can't be altered later.
          </p>
        </details>
      </section>

      {/* 4. See a Sample Report */}
      <Link to="/sample-report" className="btn block">
        See a Sample Report
      </Link>

      {/* 5. Pricing summary */}
      <section className="card stack">
        <strong>First inspection free — no card required.</strong>
        <p className="small">$25 one report · $39 move-in + move-out.</p>
        <p className="muted small">{RETENTION_RULE_LINE}</p>
        <Link to="/pricing" className="btn block">
          See Prices
        </Link>
      </section>

      {/* 6. Link to State Rules */}
      <section className="card small">
        <strong>Know your state's deposit laws — free guides for all 50 states.</strong>
        <p className="muted">
          Plain-English deposit limits, return deadlines, deductions, and penalties for all 50 states and DC.{" "}
          <a href="/security-deposits">Read state guides →</a>
        </p>
      </section>

      {/* Pilot status bar if active */}
      {pilot && (
        <section className="card pilot-bar stack small">
          <div className="row between">
            <strong>
              {pilot.companyName} · {isActivePortfolioOrg(pilot) ? "Portfolio Plan" : "10-Inspection Free Pilot"}
            </strong>
            <span className={`badge ${isActivePortfolioOrg(pilot) || pilot.freeTurnoversRemaining > 0 ? "plan" : "best"}`}>
              {isActivePortfolioOrg(pilot) ? "Active · Unlimited" : pilotCounterLabel(pilot)}
            </span>
          </div>
          {isActivePortfolioOrg(pilot) ? (
            <div className="row between">
              <span className="muted">Saved online backup active for all reports</span>
              <Link to="/archive" className="link">
                Open Backup →
              </Link>
            </div>
          ) : pilot.freeTurnoversRemaining === 0 ? (
            <div className="row between">
              <span className="muted">Free pilot used — existing inspections stay unlocked.</span>
              <a
                href={buildCheckoutUrl(paymentLinks().portfolio, `org_${pilot.orgCode}`)}
                className="link"
                rel="noopener"
              >
                Portfolio Plan ($3.22/unit/mo) →
              </a>
            </div>
          ) : (
            <div className="row between">
              <span className="muted">Team code {pilot.orgCode}</span>
              <Link to="/pilot" className="link">
                Pilot details →
              </Link>
            </div>
          )}
        </section>
      )}

      {/* 7. My Inspections */}
      <section className="stack">
        <div className="row between">
          <h2>My Inspections</h2>
          <button className="link" onClick={() => fileRef.current?.click()}>
            Import file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => onImport(e.target.files?.[0])}
          />
        </div>
        {msg && <p className="error">{msg}</p>}
        {items === null && <p className="muted">Loading…</p>}
        {items && items.length === 0 && (
          <div className="card muted">No inspections yet. Your first one is free.</div>
        )}
        {items?.map((t) => {
          const photos = t.rooms.reduce((n, r) => n + r.photos.length, 0);
          return (
            <Link key={t.id} to={`/t/${t.id}`} className="card list-item">
              <div className="row between">
                <strong>
                  {t.propertyAddress}
                  {t.unit ? ` · Unit ${t.unit}` : ""}
                </strong>
                <span className={`badge ${t.seal ? "sealed" : "draft"}`}>{t.seal ? "Signed & locked" : "Draft"}</span>
              </div>
              {leaseCoverage(t, items ?? []).covered && leaseCoverage(t, items ?? []).archivedUntilUtc && (
                <div>
                  <span className="badge plan">{archiveBadgeLabel(leaseCoverage(t, items ?? []).archivedUntilUtc!)}</span>
                </div>
              )}
              <div className="muted small">
                {kindLabel(t.kind)} · {t.rooms.length} rooms · {photos} photos · {t.signatures.length}/2 signatures
              </div>
              <div className="muted small">
                Invite code {t.inviteCode} · Updated {formatUtc(t.updatedAtUtc)}
              </div>
            </Link>
          );
        })}
        {items && items.length > 0 && (
          <details className="muted small">
            <summary>Manage</summary>
            {items.map((t) => (
              <div key={t.id} className="row between">
                <span>
                  {t.propertyAddress} ({kindLabel(t.kind)})
                </span>
                <button
                  className="link danger"
                  onClick={async () => {
                    if (confirm("Delete this inspection from this device?")) {
                      await deleteTurnover(t.id);
                      refresh();
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </details>
        )}
      </section>

      <section className="card small stack">
        <div>
          <strong>Saved online backup &amp; restore</strong>
          <p className="muted">
            Restore a backed-up report and photos on any phone with your invite code.{" "}
            <Link to="/archive">Open Saved Online Backup →</Link>
          </p>
        </div>
        {!pilot && (
          <div>
            <strong>Manage multiple rentals?</strong>{" "}
            <Link to="/pilot">Try 10 inspections free →</Link>
          </div>
        )}
      </section>
    </div>
  );
}

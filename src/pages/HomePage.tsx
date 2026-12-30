import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deleteTurnover, importTurnoverJson, listTurnovers } from "../lib/storage";
import type { Turnover } from "../types";
import { kindLabel } from "../types";
import { formatUtc } from "../lib/ids";
import { useRole } from "../components/roleContext";
import { isSupabaseConfigured } from "../lib/supabase";
import { buildCheckoutUrl, paymentLinks } from "../lib/billing";
import { archiveBadgeLabel, leaseCoverage } from "../lib/archive";
import { isActivePortfolioOrg, PILOT_CHANGED_EVENT, pilotCounterLabel, readPilotOrg, refreshPilotOrg, type PilotOrg } from "../lib/pilot";

export function HomePage() {
  const [items, setItems] = useState<Turnover[] | null>(null);
  const [pilot, setPilot] = useState<PilotOrg | null>(() => readPilotOrg());
  const { role } = useRole();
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
      <section className="hero card">
        <h1>Neutral move-in & move-out proof</h1>
        <p>
          Guided, timestamped, GPS-tagged photos hashed with SHA-256 on your phone, signed by both tenant and
          landlord/PMC.
        </p>
        <p className="muted small">
          You're viewing as <strong>{role === "tenant" ? "Renter" : "Landlord / PMC"}</strong>. LeaseLens never holds or
          touches security deposit funds.
        </p>
        <Link to="/new" className="btn primary block">
          + New turnover
        </Link>
      </section>

      {pilot ? (
        <section className="card pilot-bar stack small">
          <div className="row between">
            <strong>{pilot.companyName} · {isActivePortfolioOrg(pilot) ? "Portfolio Plan" : "PMC Pilot"}</strong>
            <span className={`badge ${isActivePortfolioOrg(pilot) || pilot.freeTurnoversRemaining > 0 ? "plan" : "best"}`}>
              {isActivePortfolioOrg(pilot) ? "Active · Unlimited" : pilotCounterLabel(pilot)}
            </span>
          </div>
          {isActivePortfolioOrg(pilot) ? (
            <div className="row between">
              <span className="muted">Cloud archive active for all org reports</span>
              <Link to="/archive" className="link">
                Open Archive →
              </Link>
            </div>
          ) : pilot.freeTurnoversRemaining === 0 ? (
            <div className="row between">
              <span className="muted">Free pilot used — existing turnovers stay unlocked.</span>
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
              <span className="muted">Org code {pilot.orgCode}</span>
              <Link to="/pilot" className="link">
                Pilot details →
              </Link>
            </div>
          )}
        </section>
      ) : (
        <Link to="/pilot" className="upgrade-cta small">
          <span>Manage multiple rentals? Try 10 unit turnovers free (PMC Pilot)</span>
          <strong>Start pilot →</strong>
        </Link>
      )}

      {!isActivePortfolioOrg(pilot) && (
        <Link to="/pricing" className="upgrade-cta small">
          <span>First move-in inspection is free · 5-year cloud archive from $25</span>
          <strong>See pricing →</strong>
        </Link>
      )}

      <section className="stack">
        <div className="row between">
          <h2>Your turnovers</h2>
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
          <div className="card muted">No turnovers yet. Create one, or join one with an invite code.</div>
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
                <span className={`badge ${t.seal ? "sealed" : "draft"}`}>{t.seal ? "Sealed" : "Draft"}</span>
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
                Code {t.inviteCode} · Updated {formatUtc(t.updatedAtUtc)}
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
                    if (confirm("Delete this turnover from this device?")) {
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

      <section className="card small">
        <strong>Cloud Archive &amp; restore</strong>
        <p className="muted">
          Restore verified archived reports and photos on any device with your invite code or org code.{" "}
          <Link to="/archive">Open Cloud Archive →</Link>
        </p>
      </section>

      <section className="card small">
        <strong>Security deposit laws by state</strong>
        <p className="muted">
          Plain-English guides for all 50 states and DC: deposit limits, return deadlines, deductions, and penalties.{" "}
          <a href="/security-deposits">Browse the state guides →</a>
        </p>
      </section>

      <section className="card muted small">
        Storage: on-device (IndexedDB){isSupabaseConfigured() ? " · Supabase configured" : ""}. Install LeaseLens from
        your browser menu ("Add to Home Screen") to use it like an app.
      </section>
    </div>
  );
}

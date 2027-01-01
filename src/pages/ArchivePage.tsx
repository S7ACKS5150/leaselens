import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listTurnovers } from "../lib/storage";
import {
  archiveBadgeLabel,
  isTurnoverArchived,
  listOrgArchivedTurnovers,
  restoreArchivedTurnover,
  type ArchivedTurnoverSummary,
} from "../lib/archive";
import {
  isActivePortfolioOrg,
  PILOT_CHANGED_EVENT,
  readPilotOrg,
  refreshPilotOrg,
  type PilotOrg,
} from "../lib/pilot";
import { RETENTION_RULE_LINE, useDocumentTitle } from "../lib/siteConfig";
import { kindLabel, type Turnover } from "../types";
import { formatUtc } from "../lib/ids";

export function ArchivePage() {
  useDocumentTitle(
    "Saved Online Backup — LeaseLens",
    "Restore backed-up move-in and move-out inspection reports and photos on any phone using your invite code.",
  );
  const navigate = useNavigate();
  const [localArchived, setLocalArchived] = useState<Turnover[]>([]);
  const [org, setOrg] = useState<PilotOrg | null>(() => readPilotOrg());
  const [orgCodeInput, setOrgCodeInput] = useState(() => readPilotOrg()?.orgCode ?? "");
  const [orgReports, setOrgReports] = useState<ArchivedTurnoverSummary[]>([]);
  const [loadingOrg, setLoadingOrg] = useState(false);

  const [restoreId, setRestoreId] = useState("");
  const [restoreCode, setRestoreCode] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [restoreErr, setRestoreErr] = useState("");

  useEffect(() => {
    listTurnovers().then((all) => setLocalArchived(all.filter((t) => isTurnoverArchived(t))));
    const syncOrg = () => setOrg(readPilotOrg());
    window.addEventListener(PILOT_CHANGED_EVENT, syncOrg);
    const cur = readPilotOrg();
    if (cur) {
      void refreshPilotOrg(cur.orgCode).then((fresh) => {
        if (fresh) setOrg(fresh);
      });
      setLoadingOrg(true);
      void listOrgArchivedTurnovers(cur.orgCode)
        .then(setOrgReports)
        .finally(() => setLoadingOrg(false));
    }
    return () => window.removeEventListener(PILOT_CHANGED_EVENT, syncOrg);
  }, []);

  const onLookupOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = orgCodeInput.trim().toUpperCase();
    if (!code) return;
    setLoadingOrg(true);
    setRestoreErr("");
    try {
      const [freshOrg, reports] = await Promise.all([refreshPilotOrg(code), listOrgArchivedTurnovers(code)]);
      if (freshOrg) setOrg(freshOrg);
      setOrgReports(reports);
      if (!freshOrg && reports.length === 0) {
        setRestoreErr("No backed-up reports found for that team code.");
      }
    } finally {
      setLoadingOrg(false);
    }
  };

  const onRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreErr("");
    const code = restoreCode.trim().toUpperCase();
    if (!code) {
      setRestoreErr("Enter the inspection's invite code to restore it.");
      return;
    }
    setRestoring(true);
    try {
      const res = await restoreArchivedTurnover({
        turnoverId: restoreId.trim() || undefined,
        inviteCode: code,
      });
      if (res.kind === "found") {
        navigate(`/t/${res.turnover.id}`);
      } else if (res.kind === "not-found") {
        setRestoreErr("No backed-up report matched that invite code (and inspection ID, if entered).");
      } else {
        setRestoreErr(res.reason || "Could not restore report.");
      }
    } finally {
      setRestoring(false);
    }
  };

  const onRestoreOrgItem = async (item: ArchivedTurnoverSummary) => {
    setRestoring(true);
    setRestoreErr("");
    try {
      const res = await restoreArchivedTurnover({ turnoverId: item.id, inviteCode: item.inviteCode });
      if (res.kind === "found") {
        navigate(`/t/${res.turnover.id}`);
      } else {
        setRestoreErr(res.kind === "not-found" ? "Report not found." : res.reason);
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Saved Online Backup</h1>
        <p>
          Restore any backed-up inspection report and its photos on any phone using its invite code or your Portfolio
          team code.
        </p>
        <p className="muted small">
          {RETENTION_RULE_LINE} On the Portfolio Plan, reports stay backed up while subscribed plus{" "}
          <strong>1 year after cancellation</strong>. Free users' on-device data is never deleted or expired.
        </p>
      </section>

      <form className="card stack" onSubmit={onRestore}>
        <h2>Restore a report on this device</h2>
        <p className="muted small">
          Restores the full signed report, signatures, and fingerprinted photos.
        </p>
        <label className="field">
          Invite code *
          <input
            value={restoreCode}
            onChange={(e) => setRestoreCode(e.target.value.toUpperCase())}
            placeholder="e.g. K7M9P2Q4"
            required
          />
        </label>
        <label className="field">
          Inspection ID <span className="opt">(optional)</span>
          <input
            value={restoreId}
            onChange={(e) => setRestoreId(e.target.value.trim())}
            placeholder="ID from your report (optional)"
          />
        </label>
        {restoreErr && <p className="error">{restoreErr}</p>}
        <button type="submit" className="btn primary block" disabled={restoring}>
          {restoring ? "Restoring…" : "Restore report & photos"}
        </button>
      </form>

      <section className="stack">
        <h2>Backed-up reports on this device</h2>
        {localArchived.length === 0 ? (
          <div className="card muted small">
            No backed-up reports on this device yet.{" "}
            <Link to="/pricing">See Prices →</Link>
          </div>
        ) : (
          localArchived.map((t) => (
            <Link key={t.id} to={`/t/${t.id}`} className="card list-item">
              <div className="row between">
                <strong>
                  {t.propertyAddress}
                  {t.unit ? ` · Unit ${t.unit}` : ""}
                </strong>
                {t.archivedUntilUtc && (
                  <span className="badge plan">{archiveBadgeLabel(t.archivedUntilUtc)}</span>
                )}
              </div>
              <div className="muted small">
                {kindLabel(t.kind)} · Code {t.inviteCode} · {t.seal ? "Signed & locked" : "Draft"} · Updated{" "}
                {formatUtc(t.updatedAtUtc)}
              </div>
            </Link>
          ))
        )}
      </section>

      <section className="card stack">
        <div className="row between">
          <h2>Portfolio / Team Backup</h2>
          {org && isActivePortfolioOrg(org) && <span className="badge plan">Portfolio active</span>}
        </div>
        <form className="row" onSubmit={onLookupOrg}>
          <input
            value={orgCodeInput}
            onChange={(e) => setOrgCodeInput(e.target.value.toUpperCase())}
            placeholder="PMC-XXXXXXXX"
            aria-label="Team code"
          />
          <button type="submit" className="btn" disabled={loadingOrg || !orgCodeInput.trim()}>
            {loadingOrg ? "Loading…" : "Load"}
          </button>
        </form>
        {orgReports.length > 0 ? (
          <div className="stack">
            {orgReports.map((item) => (
              <div key={item.id} className="card stack small">
                <div className="row between">
                  <strong>
                    {item.propertyAddress}
                    {item.unit ? ` · Unit ${item.unit}` : ""}
                  </strong>
                  <span className="badge plan">{archiveBadgeLabel(item.archivedUntilUtc)}</span>
                </div>
                <div className="muted">
                  {kindLabel(item.kind)} · {item.photoCount} photo{item.photoCount === 1 ? "" : "s"} · Code{" "}
                  {item.inviteCode} · {item.sealedAtUtc ? "Signed & locked" : "Draft"}
                </div>
                <button
                  type="button"
                  className="btn block"
                  disabled={restoring}
                  onClick={() => onRestoreOrgItem(item)}
                >
                  Restore to this phone
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">
            {loadingOrg
              ? "Checking team backup…"
              : "Enter your team code to list and restore every backed-up report across your rentals."}
          </p>
        )}
      </section>
    </div>
  );
}

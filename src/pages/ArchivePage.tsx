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
import { kindLabel, type Turnover } from "../types";
import { formatUtc } from "../lib/ids";

export function ArchivePage() {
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
        setRestoreErr("No archived reports found for that org code.");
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
      setRestoreErr("Enter the report's invite code to restore it.");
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
        setRestoreErr("No cloud report matched that invite code (and turnover ID, if entered).");
      } else {
        setRestoreErr(res.reason || "Could not restore report from cloud.");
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
        setRestoreErr(res.kind === "not-found" ? "Report not found in cloud." : res.reason);
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Cloud Archive</h1>
        <p>
          Server-verified long-term cloud storage for paid condition reports and photos. Restore any archived report on
          any phone using its invite code or your Portfolio org code.
        </p>
        <p className="muted small">
          One-time reports ($25 / $39) are archived for <strong>5 years</strong>. Portfolio Plan reports stay archived
          while subscribed plus <strong>1 year after cancellation</strong>. Free users' local device data is never
          deleted or expired.
        </p>
      </section>

      <form className="card stack" onSubmit={onRestore}>
        <h2>Restore a report on this device</h2>
        <p className="muted small">
          Restores the full sealed report, signatures, and hashed photos from the cloud.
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
          Turnover ID <span className="opt">(optional)</span>
          <input
            value={restoreId}
            onChange={(e) => setRestoreId(e.target.value.trim())}
            placeholder="UUID from your report (optional)"
          />
        </label>
        {restoreErr && <p className="error">{restoreErr}</p>}
        <button type="submit" className="btn primary block" disabled={restoring}>
          {restoring ? "Restoring from cloud…" : "Restore report & photos"}
        </button>
      </form>

      <section className="stack">
        <h2>Archived reports on this device</h2>
        {localArchived.length === 0 ? (
          <div className="card muted small">
            No server-verified archived reports on this device yet.{" "}
            <Link to="/pricing">See archive plans →</Link>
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
                {kindLabel(t.kind)} · Code {t.inviteCode} · {t.seal ? "Sealed" : "Draft"} · Updated{" "}
                {formatUtc(t.updatedAtUtc)}
              </div>
            </Link>
          ))
        )}
      </section>

      <section className="card stack">
        <div className="row between">
          <h2>Portfolio / Org Cloud Archive</h2>
          {org && isActivePortfolioOrg(org) && <span className="badge plan">Portfolio active</span>}
        </div>
        <form className="row" onSubmit={onLookupOrg}>
          <input
            value={orgCodeInput}
            onChange={(e) => setOrgCodeInput(e.target.value.toUpperCase())}
            placeholder="PMC-XXXXXXXX"
            aria-label="Org code"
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
                  {item.inviteCode} · {item.sealedAtUtc ? "Sealed" : "Draft"}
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
              ? "Checking org cloud archive…"
              : "Enter your PMC org code to list and restore every archived report across your portfolio."}
          </p>
        )}
      </section>
    </div>
  );
}

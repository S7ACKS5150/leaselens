import { useEffect, useState } from "react";
import { getSyncStatus, subscribeSyncStatus, syncTurnover, isCloudConfigured, type SyncStatus } from "../lib/supabaseSync";

export function SyncBadge({ turnoverId, onSynced }: { turnoverId: string; onSynced?: (changed: boolean) => void }) {
  const [status, setStatus] = useState<SyncStatus>(() => getSyncStatus(turnoverId));

  useEffect(() => {
    const refresh = () => setStatus({ ...getSyncStatus(turnoverId) });
    refresh();
    const unsub = subscribeSyncStatus(refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      unsub();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [turnoverId]);

  const retry = async () => {
    const before = JSON.stringify(status);
    void before;
    const res = await syncTurnover(turnoverId);
    onSynced?.(Boolean(res.turnover));
  };

  const showRetry = isCloudConfigured() && status.state !== "syncing";

  return (
    <div className={`card sync sync-${status.state}`} role="status" aria-live="polite">
      <div className="row between">
        <div>
          <strong className="small">
            <span className="sync-dot" aria-hidden /> {status.label}
          </strong>
          {status.detail && status.state !== "synced" && <div className="muted small">{status.detail}</div>}
          {status.state === "synced" && status.at && (
            <div className="muted small">Last sync {new Date(status.at).toISOString().slice(11, 19)} UTC</div>
          )}
        </div>
        {showRetry && (
          <button className="btn small-btn" onClick={retry}>
            Sync now
          </button>
        )}
      </div>
    </div>
  );
}

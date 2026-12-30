import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTurnover } from "../lib/useTurnover";
import { buildInviteLink } from "../lib/invite";
import { kindLabel, type Role } from "../types";
import { formatUtc } from "../lib/ids";
import { exportTurnoverJson, getTurnover, listTurnovers } from "../lib/storage";
import { verifyReportSeal } from "../lib/seal";
import { SyncBadge } from "../components/SyncBadge";
import { isCloudConfigured } from "../lib/supabaseSync";
import { archiveBadgeLabel, isTurnoverArchived, leaseCoverage } from "../lib/archive";
import { trackEvent } from "../lib/analytics";
import { useRole } from "../components/roleContext";

export function TurnoverPage() {
  const { id } = useParams();
  const { turnover: t, update } = useTurnover(id);
  const { role } = useRole();
  const [copied, setCopied] = useState("");
  const [newRoom, setNewRoom] = useState("");
  const [busy, setBusy] = useState(false);
  const [sealCheck, setSealCheck] = useState<string>("");
  const [linkedCoverage, setLinkedCoverage] = useState<{ covered: boolean; archivedUntilUtc: string | null; viaLinkedLeasePack: boolean } | null>(null);

  // Full Lease Pack coverage can come from the linked move-in / move-out on this device.
  useEffect(() => {
    let alive = true;
    if (!t) return;
    listTurnovers().then((all) => alive && setLinkedCoverage(leaseCoverage(t, all)));
    return () => {
      alive = false;
    };
  }, [t]);

  if (t === undefined) return <p className="muted">Loading…</p>;
  if (t === null)
    return (
      <div className="card">
        Turnover not found on this device. <Link to="/join">Join with an invite</Link>
      </div>
    );

  const link = buildInviteLink(t);
  const locked = t.seal !== null;
  const photos = t.rooms.reduce((n, r) => n + r.photos.length, 0);
  const otherRole: Role = t.createdBy === "landlord" ? "tenant" : "landlord";
  const otherJoined =
    Boolean(t.participants?.some((p) => p.role === otherRole)) ||
    t.signatures.some((s) => s.role === otherRole) ||
    t.rooms.some((r) => r.photos.some((p) => p.capturedBy === otherRole));
  const isInvitedParty = Boolean(t.joinedViaInvite) || role !== t.createdBy;
  const covered = isTurnoverArchived(t) || Boolean(linkedCoverage?.covered);
  const coverageUntil = t.archivedUntilUtc ?? linkedCoverage?.archivedUntilUtc ?? null;

  const share = async () => {
    void trackEvent("invite_shared", { turnoverId: t.id, props: { kind: t.kind } });
    const text = `LeaseLens ${kindLabel(t.kind)} inspection for ${t.propertyAddress}${t.unit ? " Unit " + t.unit : ""}. Invite code ${t.inviteCode}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "LeaseLens invite", text, url: link });
        return;
      }
    } catch {
      /* cancelled */
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Invite link copied");
    } catch {
      setCopied(link);
    }
  };

  const addRoom = async () => {
    const n = newRoom.trim();
    if (!n || locked) return;
    await update((d) => {
      if (!d.rooms.some((r) => r.name.toLowerCase() === n.toLowerCase()))
        d.rooms.push({ id: crypto.randomUUID(), name: n, custom: true, photos: [] });
    });
    setNewRoom("");
  };

  const exportFile = () => {
    const blob = exportTurnoverJson(t);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `LeaseLens-${t.inviteCode}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const pdf = async () => {
    setBusy(true);
    try {
      const mi = t.linkedMoveInId ? await getTurnover(t.linkedMoveInId) : null;
      const { downloadConditionReportPdf } = await import("../lib/pdf");
      await downloadConditionReportPdf(t, mi ?? null);
      void trackEvent("pdf_downloaded", { turnoverId: t.id, props: { kind: t.kind, sealed: locked } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="row between">
        <h1>
          {kindLabel(t.kind)} · {t.propertyAddress}
        </h1>
        <span className={`badge ${locked ? "sealed" : "draft"}`}>{locked ? "Sealed" : "Draft"}</span>
      </div>
      <div className="card stack small">
        {t.unit && <div>Unit: {t.unit}</div>}
        <div>
          Lease: {t.leaseStart || "—"} → {t.leaseEnd || "—"}
        </div>
        <div>
          Landlord/PMC: {t.landlordName} {t.landlordEmail && <span className="muted">({t.landlordEmail})</span>}
        </div>
        <div>
          Tenant: {t.tenantName} {t.tenantEmail && <span className="muted">({t.tenantEmail})</span>}
        </div>
        <div className="muted">
          {photos} photos · {t.signatures.length}/2 signatures · Created {formatUtc(t.createdAtUtc)}
        </div>
      </div>

      <SyncBadge turnoverId={t.id} />
      {covered && coverageUntil && (
        <div className="card row between small">
          <strong>{linkedCoverage?.viaLinkedLeasePack ? "Covered by Full Lease Pack" : "Verified Cloud Archive"}</strong>
          <span className="badge plan">{archiveBadgeLabel(coverageUntil)}</span>
        </div>
      )}

      <section className="card stack small" aria-label="Inspection progress">
        <strong>Progress checklist</strong>
        <ul className="checklist">
          <li className={photos > 0 ? "done" : ""}>
            <span className="check-mark" aria-hidden>{photos > 0 ? "✓" : "1"}</span>
            <span>Rooms — {photos > 0 ? `${photos} photo${photos === 1 ? "" : "s"} added` : "Add room photos"}</span>
          </li>
          <li className={otherJoined ? "done" : ""}>
            <span className="check-mark" aria-hidden>{otherJoined ? "✓" : "2"}</span>
            <span>Invite — {otherJoined ? "Joined" : "Waiting for the other party"}</span>
          </li>
          <li className={t.signatures.length >= 2 ? "done" : ""}>
            <span className="check-mark" aria-hidden>{t.signatures.length >= 2 ? "✓" : "3"}</span>
            <span>Signatures — {t.signatures.length}/2 signed</span>
          </li>
          <li className={locked ? "done" : ""}>
            <span className="check-mark" aria-hidden>{locked ? "✓" : "4"}</span>
            <span>Seal — {locked ? "Sealed & locked" : "Lock report after both sign"}</span>
          </li>
        </ul>
      </section>

      <div className="card stack">
        <div className="row between">
          <strong>Invite the other party</strong>
          <span className={`badge ${otherJoined ? "plan" : "draft"}`}>
            {otherJoined ? "Joined" : "Waiting for the other party"}
          </span>
        </div>
        <div className="code">{t.inviteCode}</div>
        <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
        <div className="row">
          <button className="btn primary" onClick={share}>
            Share invite link
          </button>
          <button className="btn" onClick={exportFile}>
            Export file
          </button>
        </div>
        {copied && <div className="muted small">{copied}</div>}
        <div className="muted small">
          {isCloudConfigured()
            ? "The other party opens this link on their phone and gets the full turnover — rooms, hashed photos and signatures — synced from the cloud."
            : "The link carries the turnover details so the other party can join on their phone. Photos stay on the device that captured them; use Export file to hand a full copy (with evidence) to the other party for signing."}
        </div>
      </div>

      {locked && isInvitedParty && (
        <section className="card stack small">
          <strong>Start your own free inspection</strong>
          <p className="muted">
            Need timestamped move-in or move-out proof for your next lease or unit? Your first move-in inspection is free.
          </p>
          <Link to="/new?src=invite" className="btn primary block">
            Start your own free inspection →
          </Link>
        </section>
      )}

      <h2>Rooms</h2>
      <div className="stack">
        {t.rooms.map((r) => {
          const dmg = r.photos.filter((p) => p.condition === "Damage Noted").length;
          return (
            <Link key={r.id} to={`/t/${t.id}/room/${r.id}`} className="card list-item row between">
              <div>
                <strong>{r.name}</strong>
                <div className="muted small">
                  {r.photos.length} photo{r.photos.length === 1 ? "" : "s"}
                  {dmg ? ` · ${dmg} damage noted` : ""}
                </div>
              </div>
              <span className={`dot ${r.photos.length ? "done" : ""}`} aria-hidden />
            </Link>
          );
        })}
      </div>
      {!locked && (
        <div className="row">
          <input value={newRoom} onChange={(e) => setNewRoom(e.target.value)} placeholder="Add custom room" />
          <button className="btn" onClick={addRoom}>
            Add
          </button>
        </div>
      )}

      <div className="stack">
        {t.kind === "move-out" && (
          <Link to={`/t/${t.id}/compare`} className="btn block">
            Side-by-side move-in comparison
          </Link>
        )}
        <Link to={`/t/${t.id}/sign`} className="btn primary block">
          {locked ? "View signatures & seal" : `Sign-off (${t.signatures.length}/2)`}
        </Link>
        <button className="btn block" onClick={pdf} disabled={busy}>
          {busy ? "Building PDF…" : `Download ${kindLabel(t.kind)} Condition Report PDF`}
        </button>
        {covered ? (
          <Link to="/archive" className="upgrade-cta small">
            <span>
              {linkedCoverage?.viaLinkedLeasePack
                ? "Covered by your Full Lease Pack · verified cloud archive active"
                : "Server-verified cloud archive active · restore on any device"}
            </span>
            <strong>Open Archive →</strong>
          </Link>
        ) : (
          <Link to={`/pricing?turnover=${t.id}`} className="upgrade-cta small">
            <span>Add 5-year verified cloud archive · flat fee, billed outside deposits</span>
            <strong>Archive report →</strong>
          </Link>
        )}
        {locked && t.seal && (
          <div className="card stack small">
            <strong>Report Seal (SHA-256)</strong>
            <code className="hash">{t.seal.reportSha256}</code>
            <div className="muted">Sealed {formatUtc(t.seal.sealedAtUtc)}</div>
            <button
              className="btn"
              onClick={async () => setSealCheck((await verifyReportSeal(t)) ? "✓ Seal verified — report has not been altered." : "⚠ Seal mismatch!")}
            >
              Verify seal now
            </button>
            {sealCheck && <div>{sealCheck}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

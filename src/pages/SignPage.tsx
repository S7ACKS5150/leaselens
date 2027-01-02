import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTurnover } from "../lib/useTurnover";
import { SignaturePad } from "../components/SignaturePad";
import type { SignerRole } from "../types";

import { sha256DataUrl } from "../lib/hash";
import { computeReportSeal } from "../lib/seal";
import { formatUtc, nowUtc } from "../lib/ids";
import { trackEvent } from "../lib/analytics";
import { useRole } from "../components/roleContext";
import { TAMPER_EVIDENT_LINE, useDocumentTitle } from "../lib/siteConfig";

function signerLabel(role: SignerRole): string {
  return role === "tenant" ? "Renter" : "Landlord";
}

function SignerBlock({
  role,
  defaultName,
  existing,
  locked,
  onSign,
}: {
  role: SignerRole;
  defaultName: string;
  existing: { signerName: string; dataUrl: string; signedAtUtc: string; sha256: string } | undefined;
  locked: boolean;
  onSign: (role: SignerRole, name: string, dataUrl: string) => Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [ink, setInk] = useState<string | null>(null);
  const [err, setErr] = useState("");

  if (existing) {
    return (
      <div className="card stack">
        <strong>{signerLabel(role)} — signed</strong>
        <img className="sig-preview" src={existing.dataUrl} alt={`${signerLabel(role)} signature`} />
        <div className="small">{existing.signerName}</div>
        <div className="muted small">{formatUtc(existing.signedAtUtc)}</div>
        <div className="muted small">Signature fingerprint</div>
        <code className="hash small">{existing.sha256}</code>
      </div>
    );
  }
  return (
    <div className="card stack">
      <strong>{signerLabel(role)}</strong>
      <label className="field">
        Full name
        <input value={name} onChange={(e) => setName(e.target.value)} disabled={locked} />
      </label>
      <SignaturePad label={`${signerLabel(role)} signature`} disabled={locked} onChange={setInk} />
      {err && <div className="error small">{err}</div>}
      <button
        className="btn primary block"
        disabled={locked}
        onClick={async () => {
          if (!name.trim()) return setErr("Enter the signer's name.");
          if (!ink) return setErr("Please draw a signature first.");
          setErr("");
          await onSign(role, name.trim(), ink);
        }}
      >
        Sign as {signerLabel(role)}
      </button>
    </div>
  );
}

export function SignPage() {
  useDocumentTitle("Both Sides Sign — LeaseLens");
  const { id } = useParams();
  const { role: activeRole } = useRole();
  const { turnover: t, update } = useTurnover(id);
  const [msg, setMsg] = useState("");

  if (t === undefined) return <p className="muted">Loading…</p>;
  if (!t) return <div className="card">Inspection not found.</div>;
  const locked = t.seal !== null;

  const onSign = async (role: SignerRole, name: string, dataUrl: string) => {
    const sha256 = await sha256DataUrl(dataUrl);
    await update((d) => {
      if (d.seal) return;
      d.signatures = d.signatures.filter((s) => s.role !== role);
      d.signatures.push({ role, signerName: name, dataUrl, signedAtUtc: nowUtc(), sha256 });
    });
  };

  const seal = async () => {
    try {
      const s = await computeReportSeal({ ...t, signatures: t.signatures });
      await update((d) => {
        d.seal = s;
      });
      void trackEvent("sealed", { turnoverId: t.id, props: { kind: t.kind } });
      setMsg("Report signed and locked.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not lock the report");
    }
  };

  const both = t.signatures.some((s) => s.role === "tenant") && t.signatures.some((s) => s.role === "landlord");

  return (
    <div className="stack">
      <Link to={`/t/${t.id}`} className="link">
        ‹ Back
      </Link>
      <h1>Signed by both sides</h1>
      <p className="muted small">
        Both sides review the room photos and notes, then sign on this device. Once both sides have signed, the report can be locked with a tamper-evident fingerprint. {TAMPER_EVIDENT_LINE} Signing confirms the condition shown; it is not an agreement about money.
      </p>
      {(["tenant", "landlord"] as SignerRole[]).map((role) => (
        <SignerBlock
          key={role + (t.signatures.find((s) => s.role === role)?.signedAtUtc ?? "")}
          role={role}
          defaultName={role === "tenant" ? t.tenantName : t.landlordName}
          existing={t.signatures.find((s) => s.role === role)}
          locked={locked}
          onSign={onSign}
        />
      ))}
      {!locked && (
        <button className="btn primary block big" disabled={!both} onClick={seal}>
          {both ? "Lock signed report" : "Waiting for both signatures"}
        </button>
      )}
      {locked && t.seal && (
        <div className="card stack small">
          <strong>🔒 Signed & locked {formatUtc(t.seal.sealedAtUtc)}</strong>
          <code className="hash">{t.seal.reportSha256}</code>
        </div>
      )}
      {locked && (t.joinedViaInvite || activeRole !== t.createdBy) && (
        <div className="card stack small">
          <strong>Start your own free inspection</strong>
          <p className="muted">Need move-in or move-out proof for your next lease or unit?</p>
          <Link to="/new?src=invite" className="btn primary block">
            Start your own free inspection →
          </Link>
        </div>
      )}
      {msg && <div className="small">{msg}</div>}
    </div>
  );
}

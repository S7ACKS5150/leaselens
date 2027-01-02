import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { decodeInvite, inviteeRoleFor } from "../lib/invite";
import { findByInviteCode, getTurnover, saveTurnover } from "../lib/storage";
import { acceptInviteInCloud, isCloudConfigured } from "../lib/supabaseSync";
import { DEFAULT_ROOMS, kindLabel, type Role, type Room, type Turnover } from "../types";
import { nowUtc, uuid } from "../lib/ids";
import { useRole } from "../components/roleContext";
import { trackEvent } from "../lib/analytics";
import { useDocumentTitle } from "../lib/siteConfig";

function recordLocalAcceptance(t: Turnover, joiningRole: Role): Turnover {
  const now = nowUtc();
  const participants = [...(t.participants ?? [])];
  if (!participants.some((p) => p.role === t.createdBy)) {
    participants.push({ role: t.createdBy, acceptedAtUtc: t.createdAtUtc });
  }
  if (!participants.some((p) => p.role === joiningRole)) {
    participants.push({ role: joiningRole, acceptedAtUtc: now });
  }
  return { ...t, participants, joinedViaInvite: true };
}

export function JoinPage() {
  useDocumentTitle(
    "Join with a Code — LeaseLens",
    "Enter an 8-character invite code from your renter or landlord to review inspection photos and sign.",
  );
  const { code } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { role, setRole } = useRole();
  const [manual, setManual] = useState(code ?? "");
  const [msg, setMsg] = useState("");
  const payload = params.get("d") ? decodeInvite(params.get("d")!) : null;
  const queryInvite = params.get("invite");
  const [busy, setBusy] = useState(false);

  // Default the invitee's role to the opposite of the inviter's role and persist it.
  // (e.g., landlord invite -> renter; renter invite -> landlord/PMC).
  const defaultedForInvite = useRef<string | null>(null);
  const expectedInviteRole: Role | null = payload ? inviteeRoleFor(payload.from) : null;
  useEffect(() => {
    if (!payload || !expectedInviteRole) return;
    if (defaultedForInvite.current === payload.code) return;
    defaultedForInvite.current = payload.code;
    setRole(expectedInviteRole);
  }, [payload, expectedInviteRole, setRole]);

  const effectiveRole: Role =
    payload && expectedInviteRole && defaultedForInvite.current !== payload.code ? expectedInviteRole : role;

  // ?invite=CODE (or /join/CODE) — accept invite & pull full turnover from cloud when sync is configured.
  useEffect(() => {
    const c = (queryInvite ?? (code && !params.get("d") ? code : "")).trim().toUpperCase();
    if (!c) return;
    (async () => {
      const local = await findByInviteCode(c);
      if (isCloudConfigured()) {
        setBusy(true);
        // Pass undefined so server defaults participant role to the opposite of created_by_role.
        const res = await acceptInviteInCloud(c);
        setBusy(false);
        if (res.kind === "found") {
          const inviteeRole = inviteeRoleFor(res.turnover.createdBy);
          setRole(inviteeRole);
          void trackEvent("invite_accepted", { turnoverId: res.turnover.id, props: { role: inviteeRole } });
          return navigate(`/t/${res.turnover.id}`, { replace: true });
        }
        if (local) return navigate(`/t/${local.id}`, { replace: true });
        setManual(c);
        setMsg(res.kind === "not-found" ? "No inspection found online for that invite code." : `Couldn't reach online storage: ${res.reason}`);
      } else if (local) {
        navigate(`/t/${local.id}`, { replace: true });
      } else {
        setManual(c);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryInvite]);

  useEffect(() => {
    if (!code) return;
    (async () => {
      const local = (payload && (await getTurnover(payload.id))) || (await findByInviteCode(code));
      if (local) navigate(`/t/${local.id}`, { replace: true });
    })();
  }, [code, payload, navigate]);

  const accept = async () => {
    if (!payload) return;
    const joiningRole: Role = effectiveRole;
    setRole(joiningRole);
    if (isCloudConfigured()) {
      setBusy(true);
      const res = await acceptInviteInCloud(payload.code, joiningRole);
      setBusy(false);
      if (res.kind === "found") {
        void trackEvent("invite_accepted", { turnoverId: res.turnover.id, props: { role: joiningRole } });
        return navigate(`/t/${res.turnover.id}`);
      }
    }
    // Never overwrite an existing local copy (which may hold photos/signatures).
    const existing = await getTurnover(payload.id);
    if (existing) {
      const updated = recordLocalAcceptance(existing, joiningRole);
      await saveTurnover(updated, { touch: false });
      void trackEvent("invite_accepted", { turnoverId: existing.id, props: { role: joiningRole } });
      return navigate(`/t/${existing.id}`);
    }
    const now = nowUtc();
    const names = payload.rooms.length ? payload.rooms : DEFAULT_ROOMS;
    const rooms: Room[] = names.map((name) => ({ id: uuid(), name, custom: !DEFAULT_ROOMS.includes(name), photos: [] }));
    const t: Turnover = recordLocalAcceptance(
      {
        id: payload.id,
        inviteCode: payload.code,
        kind: payload.kind,
        createdBy: payload.from,
        propertyAddress: payload.address,
        unit: payload.unit,
        stateCode: payload.state,
        leaseStart: payload.leaseStart,
        leaseEnd: payload.leaseEnd,
        landlordName: payload.landlordName,
        landlordEmail: payload.landlordEmail,
        tenantName: payload.tenantName,
        tenantEmail: payload.tenantEmail,
        linkedMoveInId: null,
        rooms,
        signatures: [],
        seal: null,
        createdAtUtc: now,
        updatedAtUtc: now,
      },
      joiningRole,
    );
    await saveTurnover(t);
    void trackEvent("invite_accepted", { turnoverId: t.id, props: { role: joiningRole } });
    navigate(`/t/${t.id}`);
  };

  const lookup = async () => {
    const found = await findByInviteCode(manual);
    if (isCloudConfigured()) {
      setBusy(true);
      const res = await acceptInviteInCloud(manual);
      setBusy(false);
      if (res.kind === "found") {
        const inviteeRole = inviteeRoleFor(res.turnover.createdBy);
        setRole(inviteeRole);
        void trackEvent("invite_accepted", { turnoverId: res.turnover.id, props: { role: inviteeRole } });
        return navigate(`/t/${res.turnover.id}`);
      }
    }
    if (found) navigate(`/t/${found.id}`);
    else
      setMsg(
        isCloudConfigured()
          ? "No inspection with that code was found online or on this device."
          : "No inspection with that code on this device. Open the full invite link sent by the other person, or import their file from My Inspections.",
      );
  };

  return (
    <div className="stack">
      <h1>Join with a Code</h1>
      <p className="muted small">An invite code is an 8-character code created when someone starts an inspection — the renter or landlord shares it with the other person so they can join, review the photos, and sign.</p>
      {busy && <div className="card muted small">Loading inspection…</div>}
      {payload ? (
        <div className="card stack">
          <strong>
            {kindLabel(payload.kind)} · {payload.address}
            {payload.unit ? ` Unit ${payload.unit}` : ""}
          </strong>
          <div className="muted small">
            Invite code {payload.code} · Landlord: {payload.landlordName} · Renter: {payload.tenantName}
          </div>
          <div className="muted small">
            Joining as {effectiveRole === "tenant" ? "Renter" : "Landlord"} (switch in top bar if needed).
          </div>
          <button className="btn primary block" onClick={accept} disabled={busy}>
            Accept & open inspection
          </button>
        </div>
      ) : (
        <div className="card stack">
          <label className="field">
            Invite code <span className="opt">(share this code with the other person so they can join and sign)</span>
            <input value={manual} onChange={(e) => setManual(e.target.value.toUpperCase())} placeholder="e.g. K7M9P2Q4" />
          </label>
          <button className="btn primary block" onClick={lookup} disabled={busy}>
            {busy ? "Looking up…" : "Open"}
          </button>
          {msg && <p className="muted small">{msg}</p>}
        </div>
      )}
    </div>
  );
}

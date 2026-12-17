import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { decodeInvite } from "../lib/invite";
import { findByInviteCode, getTurnover, saveTurnover } from "../lib/storage";
import { DEFAULT_ROOMS, kindLabel, type Room, type Turnover } from "../types";
import { nowUtc, uuid } from "../lib/ids";
import { useRole } from "../components/roleContext";

export function JoinPage() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { role } = useRole();
  const [manual, setManual] = useState(code ?? "");
  const [msg, setMsg] = useState("");
  const payload = params.get("d") ? decodeInvite(params.get("d")!) : null;

  useEffect(() => {
    if (!code) return;
    (async () => {
      const local = (payload && (await getTurnover(payload.id))) || (await findByInviteCode(code));
      if (local) navigate(`/t/${local.id}`, { replace: true });
    })();
  }, [code, payload, navigate]);

  const accept = async () => {
    if (!payload) return;
    // Never overwrite an existing local copy (which may hold photos/signatures).
    const existing = await getTurnover(payload.id);
    if (existing) return navigate(`/t/${existing.id}`);
    const now = nowUtc();
    const names = payload.rooms.length ? payload.rooms : DEFAULT_ROOMS;
    const rooms: Room[] = names.map((name) => ({ id: uuid(), name, custom: !DEFAULT_ROOMS.includes(name), photos: [] }));
    const t: Turnover = {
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
    };
    await saveTurnover(t);
    navigate(`/t/${t.id}`);
  };

  const lookup = async () => {
    const found = await findByInviteCode(manual);
    if (found) navigate(`/t/${found.id}`);
    else setMsg("No turnover with that code on this device. Ask the sender to share the full invite link.");
  };

  return (
    <div className="stack">
      <h1>Join a turnover</h1>
      {payload ? (
        <div className="card stack">
          <strong>
            {kindLabel(payload.kind)} · {payload.address} {payload.unit ? `· Unit ${payload.unit}` : ""}
          </strong>
          <div className="small">Landlord/PMC: {payload.landlordName}</div>
          <div className="small">Tenant: {payload.tenantName}</div>
          <div className="small muted">
            Lease {payload.leaseStart || "—"} → {payload.leaseEnd || "—"} · {payload.rooms.length} rooms
          </div>
          <div className="small muted">You'll join as {role === "tenant" ? "Renter" : "Landlord / PMC"}.</div>
          <button className="btn primary block" onClick={accept}>
            Accept invite
          </button>
        </div>
      ) : (
        <div className="card stack">
          <label className="field">
            Invite code
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value.toUpperCase())}
              placeholder="e.g. 7KQ2M9XD"
              autoCapitalize="characters"
            />
          </label>
          <button className="btn primary block" onClick={lookup}>
            Find turnover
          </button>
          {msg && <p className="muted small">{msg}</p>}
        </div>
      )}
    </div>
  );
}

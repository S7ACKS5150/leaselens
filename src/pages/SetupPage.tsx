import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useRole } from "../components/roleContext";
import { DEFAULT_ROOMS, type Room, type Turnover, type TurnoverKind } from "../types";
import { inviteCode, nowUtc, uuid } from "../lib/ids";
import { listTurnovers, saveTurnover } from "../lib/storage";
import { STATE_DEPOSIT_RULES } from "../data/stateDepositRules";
import { useEffect } from "react";

export function SetupPage() {
  const { role } = useRole();
  const navigate = useNavigate();
  const [kind, setKind] = useState<TurnoverKind>("move-in");
  const [f, setF] = useState({
    propertyAddress: "",
    unit: "",
    stateCode: "",
    leaseStart: "",
    leaseEnd: "",
    landlordName: "",
    landlordEmail: "",
    tenantName: "",
    tenantEmail: "",
  });
  const [linkedMoveInId, setLinkedMoveInId] = useState<string>("");
  const [moveIns, setMoveIns] = useState<Turnover[]>([]);
  const [customRooms, setCustomRooms] = useState<string[]>([]);
  const [newRoom, setNewRoom] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    listTurnovers().then((all) => setMoveIns(all.filter((t) => t.kind === "move-in")));
  }, []);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  const addRoom = () => {
    const n = newRoom.trim();
    if (!n) return;
    if ([...DEFAULT_ROOMS, ...customRooms].some((r) => r.toLowerCase() === n.toLowerCase())) {
      setNewRoom("");
      return;
    }
    setCustomRooms([...customRooms, n]);
    setNewRoom("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.propertyAddress.trim()) return setError("Property address is required.");
    if (!f.landlordName.trim() || !f.tenantName.trim()) return setError("Landlord/PMC and tenant names are required.");
    const linked = kind === "move-out" && linkedMoveInId ? moveIns.find((m) => m.id === linkedMoveInId) : undefined;
    const roomNames = linked ? linked.rooms.map((r) => r.name) : [...DEFAULT_ROOMS, ...customRooms];
    const rooms: Room[] = roomNames.map((name) => ({
      id: uuid(),
      name,
      custom: !DEFAULT_ROOMS.includes(name),
      photos: [],
    }));
    if (linked) {
      for (const c of customRooms) if (!rooms.some((r) => r.name === c)) rooms.push({ id: uuid(), name: c, custom: true, photos: [] });
    }
    const now = nowUtc();
    const t: Turnover = {
      id: uuid(),
      inviteCode: inviteCode(),
      kind,
      createdBy: role,
      ...f,
      propertyAddress: f.propertyAddress.trim(),
      linkedMoveInId: linked ? linked.id : null,
      rooms,
      signatures: [],
      seal: null,
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    await saveTurnover(t);
    navigate(`/t/${t.id}`);
  };

  const pickLinked = (id: string) => {
    setLinkedMoveInId(id);
    const m = moveIns.find((x) => x.id === id);
    if (m) {
      setF({
        propertyAddress: m.propertyAddress,
        unit: m.unit,
        stateCode: m.stateCode,
        leaseStart: m.leaseStart,
        leaseEnd: m.leaseEnd,
        landlordName: m.landlordName,
        landlordEmail: m.landlordEmail,
        tenantName: m.tenantName,
        tenantEmail: m.tenantEmail,
      });
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <h1>New turnover</h1>
      <p className="muted small">Creating as {role === "tenant" ? "Renter" : "Landlord / PMC"}.</p>

      <div className="segmented" role="group" aria-label="Turnover type">
        <button type="button" className={kind === "move-in" ? "active" : ""} onClick={() => setKind("move-in")}>
          Move-In
        </button>
        <button type="button" className={kind === "move-out" ? "active" : ""} onClick={() => setKind("move-out")}>
          Move-Out
        </button>
      </div>

      {kind === "move-out" && (
        <label className="field">
          Link move-in report (for side-by-side comparison)
          <select value={linkedMoveInId} onChange={(e) => pickLinked(e.target.value)}>
            <option value="">— None on this device —</option>
            {moveIns.map((m) => (
              <option key={m.id} value={m.id}>
                {m.propertyAddress} {m.unit ? `#${m.unit}` : ""} · {m.leaseStart || "no start date"}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="field">
        Property address *
        <input value={f.propertyAddress} onChange={set("propertyAddress")} placeholder="123 Main St, City" autoComplete="street-address" />
      </label>
      <div className="grid2">
        <label className="field">
          Unit
          <input value={f.unit} onChange={set("unit")} placeholder="4B" />
        </label>
        <label className="field">
          State
          <select value={f.stateCode} onChange={set("stateCode")}>
            <option value="">—</option>
            {STATE_DEPOSIT_RULES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid2">
        <label className="field">
          Lease start
          <input type="date" value={f.leaseStart} onChange={set("leaseStart")} />
        </label>
        <label className="field">
          Lease end
          <input type="date" value={f.leaseEnd} onChange={set("leaseEnd")} />
        </label>
      </div>
      <label className="field">
        Landlord / PMC name *
        <input value={f.landlordName} onChange={set("landlordName")} autoComplete="off" />
      </label>
      <label className="field">
        Landlord / PMC email
        <input type="email" inputMode="email" value={f.landlordEmail} onChange={set("landlordEmail")} />
      </label>
      <label className="field">
        Tenant name *
        <input value={f.tenantName} onChange={set("tenantName")} autoComplete="off" />
      </label>
      <label className="field">
        Tenant email
        <input type="email" inputMode="email" value={f.tenantEmail} onChange={set("tenantEmail")} />
      </label>

      <div className="card stack">
        <strong>Rooms</strong>
        <div className="chips">
          {(linkedMoveInId ? moveIns.find((m) => m.id === linkedMoveInId)?.rooms.map((r) => r.name) ?? DEFAULT_ROOMS : DEFAULT_ROOMS).map((r) => (
            <span key={r} className="chip">
              {r}
            </span>
          ))}
          {customRooms.map((r) => (
            <span key={r} className="chip custom">
              {r}
              <button type="button" aria-label={`Remove ${r}`} onClick={() => setCustomRooms(customRooms.filter((x) => x !== r))}>
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="row">
          <input value={newRoom} onChange={(e) => setNewRoom(e.target.value)} placeholder="Add custom room (e.g. Garage)" />
          <button type="button" className="btn" onClick={addRoom}>
            Add
          </button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      <button className="btn primary block" type="submit">
        Create & get invite link
      </button>
    </form>
  );
}

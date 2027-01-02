import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useRole } from "../components/roleContext";
import { useDocumentTitle } from "../lib/siteConfig";
import { DEFAULT_ROOMS, type Room, type Turnover, type TurnoverKind } from "../types";
import { inviteCode, nowUtc, uuid } from "../lib/ids";
import { getTurnover, listTurnovers, saveTurnover } from "../lib/storage";
import { STATE_DEPOSIT_RULES, stateSlug } from "../data/stateDepositRules";
import { trackEvent } from "../lib/analytics";
import { isActivePortfolioOrg, PILOT_CHANGED_EVENT, pilotCounterLabel, readPilotOrg, refreshPilotOrg, type PilotOrg } from "../lib/pilot";
import { buildCheckoutUrl, paymentLinks } from "../lib/billing";
import { pricingReturnPath } from "../lib/checkoutLink";

export function SetupPage() {
  useDocumentTitle(
    "Start an Inspection — LeaseLens",
    "Start a free guided move-in or move-out rental inspection on your phone.",
  );
  const { role } = useRole();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const srcParam = (params.get("src") ?? "").trim().toLowerCase();
  const isFromGuide = srcParam.startsWith("guide-");
  const kindParam = params.get("kind");
  const fromParam = (params.get("from") ?? "").trim();
  const returnToPricing = params.get("next") === "pricing";
  const pricingPlan = params.get("plan");

  const guideStateCode = (() => {
    if (!isFromGuide) return "";
    const slug = srcParam.slice("guide-".length);
    const match = STATE_DEPOSIT_RULES.find((s) => stateSlug(s) === slug);
    return match?.code ?? "";
  })();

  const [kind, setKind] = useState<TurnoverKind>(() =>
    kindParam === "move-out" ? "move-out" : "move-in",
  );
  const [f, setF] = useState({
    propertyAddress: "",
    unit: "",
    stateCode: guideStateCode,
    leaseStart: "",
    leaseEnd: "",
    landlordName: "",
    landlordEmail: "",
    tenantName: "",
    tenantEmail: "",
  });
  const [linkedMoveInId, setLinkedMoveInId] = useState<string>(fromParam);
  const [moveIns, setMoveIns] = useState<Turnover[]>([]);
  const [customRooms, setCustomRooms] = useState<string[]>([]);
  const [newRoom, setNewRoom] = useState("");
  const [error, setError] = useState("");
  const [pilot, setPilot] = useState<PilotOrg | null>(() => readPilotOrg());

  useEffect(() => {
    const syncPilot = () => setPilot(readPilotOrg());
    window.addEventListener(PILOT_CHANGED_EVENT, syncPilot);
    const cur = readPilotOrg();
    if (cur) void refreshPilotOrg(cur.orgCode).then((fresh) => fresh && setPilot(fresh));
    return () => window.removeEventListener(PILOT_CHANGED_EVENT, syncPilot);
  }, []);

  useEffect(() => {
    let alive = true;
    listTurnovers().then(async (all) => {
      if (!alive) return;
      const mis = all.filter((t) => t.kind === "move-in");
      setMoveIns(mis);
      if (fromParam) {
        const target = mis.find((m) => m.id === fromParam) ?? (await getTurnover(fromParam));
        if (alive && target) {
          setKind("move-out");
          setLinkedMoveInId(target.id);
          setF({
            propertyAddress: target.propertyAddress,
            unit: target.unit,
            stateCode: target.stateCode,
            leaseStart: target.leaseStart,
            leaseEnd: target.leaseEnd,
            landlordName: target.landlordName,
            landlordEmail: target.landlordEmail,
            tenantName: target.tenantName,
            tenantEmail: target.tenantEmail,
          });
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [fromParam]);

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

  const portfolioActive = isActivePortfolioOrg(pilot);
  const pilotExhausted = Boolean(pilot && !portfolioActive && pilot.freeTurnoversRemaining <= 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pilotExhausted) {
      return setError("All 10 free pilot inspections are used. Upgrade to the Portfolio Plan to create more inspections.");
    }
    if (!f.propertyAddress.trim()) return setError("Property address is required.");
    if (!f.landlordName.trim() || !f.tenantName.trim()) return setError("Landlord and renter names are required.");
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
      orgCode: pilot && (portfolioActive || pilot.freeTurnoversRemaining > 0) ? pilot.orgCode : null,
      participants: [{ role, acceptedAtUtc: now }],
      rooms,
      signatures: [],
      seal: null,
      createdAtUtc: now,
      updatedAtUtc: now,
    };
    await saveTurnover(t);
    void trackEvent("turnover_created", {
      turnoverId: t.id,
      props: {
        kind: t.kind,
        role,
        ...(srcParam ? { source: srcParam } : {}),
      },
    });
    navigate(returnToPricing ? pricingReturnPath(t.id, pricingPlan) : `/t/${t.id}`);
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
      <h1>{kind === "move-out" ? "Start Move-Out Inspection" : "Start Move-In Inspection"}</h1>
      <p className="muted small">Creating as {role === "tenant" ? "Renter" : "Landlord"}.</p>

      {isFromGuide && (
        <div className="card small">
          <strong>Quick move-in setup</strong>
          <p className="muted">
            Move-in is preselected. Only property address and both names are required — every other field is optional.
          </p>
        </div>
      )}

      {pilot && (
        <div className="card pilot-bar stack small">
          <div className="row between">
            <strong>{pilot.companyName} · {portfolioActive ? "Portfolio Plan" : "10-Inspection Free Pilot"}</strong>
            <span className={`badge ${portfolioActive || pilot.freeTurnoversRemaining > 0 ? "plan" : "best"}`}>
              {portfolioActive ? "Active · Unlimited" : pilotCounterLabel(pilot)}
            </span>
          </div>
          {pilotExhausted && (
            <div className="stack">
              <span className="muted">
                All 10 free pilot inspections are used. Inspections already underway are not blocked.
              </span>
              <a
                href={buildCheckoutUrl(paymentLinks().portfolio, `org_${pilot.orgCode}`)}
                className="btn primary block"
                rel="noopener"
              >
                Upgrade — Portfolio Plan ($3.22/unit/month)
              </a>
            </div>
          )}
        </div>
      )}

      <div className="segmented" role="group" aria-label="Inspection type">
        <button type="button" className={kind === "move-in" ? "active" : ""} onClick={() => setKind("move-in")}>
          Move-In
        </button>
        <button type="button" className={kind === "move-out" ? "active" : ""} onClick={() => setKind("move-out")}>
          Move-Out
        </button>
      </div>

      {kind === "move-out" && (
        <label className="field">
          Link move-in report <span className="opt">(optional, for side-by-side comparison)</span>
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
          Unit <span className="opt">(optional)</span>
          <input value={f.unit} onChange={set("unit")} placeholder="4B" />
        </label>
        <label className="field">
          State <span className="opt">(optional)</span>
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
          Lease start <span className="opt">(optional)</span>
          <input type="date" value={f.leaseStart} onChange={set("leaseStart")} />
        </label>
        <label className="field">
          Lease end <span className="opt">(optional)</span>
          <input type="date" value={f.leaseEnd} onChange={set("leaseEnd")} />
        </label>
      </div>
      <label className="field">
        Landlord name *
        <input value={f.landlordName} onChange={set("landlordName")} autoComplete="off" />
      </label>
      <label className="field">
        Landlord email <span className="opt">(optional)</span>
        <input type="email" inputMode="email" value={f.landlordEmail} onChange={set("landlordEmail")} />
      </label>
      <label className="field">
        Renter name *
        <input value={f.tenantName} onChange={set("tenantName")} autoComplete="off" />
      </label>
      <label className="field">
        Renter email <span className="opt">(optional)</span>
        <input type="email" inputMode="email" value={f.tenantEmail} onChange={set("tenantEmail")} />
      </label>

      <div className="card stack">
        <strong>
          Rooms <span className="opt">(optional to customize)</span>
        </strong>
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
      <button className="btn primary block" type="submit" disabled={pilotExhausted}>
        Create & get invite link
      </button>
      {pilotExhausted && (
        <p className="muted small">
          Already have an inspection in progress? <Link to="/">Open My Inspections</Link> — nothing in progress is locked.
        </p>
      )}
    </form>
  );
}

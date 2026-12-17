import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTurnover } from "../lib/useTurnover";
import { getTurnover, listTurnovers } from "../lib/storage";
import type { Room, Turnover } from "../types";
import { formatUtc } from "../lib/ids";

function RoomColumn({ title, room }: { title: string; room: Room | undefined }) {
  return (
    <div className="cmp-col">
      <div className="cmp-title">{title}</div>
      {!room || room.photos.length === 0 ? (
        <div className="cmp-empty muted small">No photos</div>
      ) : (
        room.photos.map((p) => (
          <div key={p.id} className="cmp-photo">
            <img src={p.dataUrl} alt={`${title} ${room.name}`} loading="lazy" />
            <div className={`small cond-text-${p.condition.replace(/\s+/g, "-").toLowerCase()}`}>{p.condition}</div>
            {p.notes && <div className="small">{p.notes}</div>}
            <div className="muted small">{formatUtc(p.capturedAtUtc)}</div>
          </div>
        ))
      )}
    </div>
  );
}

export function ComparePage() {
  const { id } = useParams();
  const { turnover: t, update } = useTurnover(id);
  const [moveIn, setMoveIn] = useState<Turnover | null>(null);
  const [candidates, setCandidates] = useState<Turnover[]>([]);

  useEffect(() => {
    if (!t) return;
    if (t.linkedMoveInId) getTurnover(t.linkedMoveInId).then((m) => setMoveIn(m ?? null));
    else setMoveIn(null);
    listTurnovers().then((all) => setCandidates(all.filter((x) => x.kind === "move-in")));
  }, [t]);

  if (t === undefined) return <p className="muted">Loading…</p>;
  if (!t) return <div className="card">Turnover not found.</div>;

  const roomNames = Array.from(
    new Set([...(moveIn?.rooms.map((r) => r.name) ?? []), ...t.rooms.map((r) => r.name)].map((n) => n)),
  );

  return (
    <div className="stack">
      <Link to={`/t/${t.id}`} className="link">
        ‹ Back
      </Link>
      <h1>Move-in vs move-out</h1>
      <label className="field">
        Move-in report
        <select
          value={t.linkedMoveInId ?? ""}
          disabled={t.seal !== null}
          onChange={(e) => update((d) => void (d.linkedMoveInId = e.target.value || null))}
        >
          <option value="">— Select move-in —</option>
          {candidates.map((m) => (
            <option key={m.id} value={m.id}>
              {m.propertyAddress} {m.unit ? `#${m.unit}` : ""} · {m.tenantName}
            </option>
          ))}
        </select>
      </label>
      {t.linkedMoveInId && !moveIn && (
        <div className="card small">The linked move-in report isn't on this device. Import its exported file from the Turnovers screen.</div>
      )}
      {roomNames.map((name) => {
        const a = moveIn?.rooms.find((r) => r.name.toLowerCase() === name.toLowerCase());
        const b = t.rooms.find((r) => r.name.toLowerCase() === name.toLowerCase());
        const changed =
          a && b && a.photos.some((p) => p.condition !== "Damage Noted") && b.photos.some((p) => p.condition === "Damage Noted");
        return (
          <section key={name} className="card stack">
            <div className="row between">
              <strong>{name}</strong>
              {changed && <span className="badge damage">New damage noted</span>}
            </div>
            <div className="cmp">
              <RoomColumn title="Move-in" room={a} />
              <RoomColumn title="Move-out" room={b} />
            </div>
          </section>
        );
      })}
    </div>
  );
}

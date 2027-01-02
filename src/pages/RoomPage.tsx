import { trackEvent } from "../lib/analytics";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTurnover } from "../lib/useTurnover";
import { CONDITION_TAGS, type ConditionTag, type EvidencePhoto } from "../types";
import { captureGps, formatGps, processCapture } from "../lib/image";
import { formatUtc, nowUtc, uuid } from "../lib/ids";
import { shortHash } from "../lib/hash";
import { useRole } from "../components/roleContext";

export function RoomPage() {
  const { id, roomId } = useParams();
  const { turnover: t, update } = useTurnover(id);
  const { role } = useRole();
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [condition, setCondition] = useState<ConditionTag>("Good");
  const [notes, setNotes] = useState("");
  const [useGps, setUseGps] = useState(true);
  const [status, setStatus] = useState("");

  if (t === undefined) return <p className="muted">Loading…</p>;
  const room = t?.rooms.find((r) => r.id === roomId);
  if (!t || !room) return <div className="card">Room not found.</div>;
  const locked = t.seal !== null;
  const idx = t.rooms.findIndex((r) => r.id === roomId);
  const next = t.rooms[idx + 1];

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || locked) return;
    setStatus("Saving photos…");
    const gps = useGps ? await captureGps() : null;
    const added: EvidencePhoto[] = [];
    for (const file of Array.from(files)) {
      try {
        const img = await processCapture(file);
        added.push({
          id: uuid(),
          dataUrl: img.dataUrl,
          width: img.width,
          height: img.height,
          sha256: img.sha256,
          originalFileName: img.originalFileName,
          originalBytes: img.originalBytes,
          capturedAtUtc: nowUtc(),
          gps,
          condition,
          notes: notes.trim(),
          capturedBy: role,
        });
      } catch {
        setStatus("Could not read one of the images.");
      }
    }
    await update((d) => {
      const r = d.rooms.find((x) => x.id === roomId);
      if (r && !d.seal) r.photos.push(...added);
    });
    if (added.length > 0) {
      void trackEvent("photos_added", { turnoverId: t.id, props: { count: added.length } });
    }
    setNotes("");
    setStatus(added.length ? `Saved ${added.length} photo${added.length === 1 ? "" : "s"} with a digital fingerprint` : "");
    if (cameraRef.current) cameraRef.current.value = "";
    if (libraryRef.current) libraryRef.current.value = "";
  };

  const changePhoto = async (pid: string, patch: Partial<EvidencePhoto>) => {
    if (locked) return;
    await update((d) => {
      const p = d.rooms.find((x) => x.id === roomId)?.photos.find((x) => x.id === pid);
      if (p && !d.seal) Object.assign(p, patch);
    });
  };

  const removePhoto = async (pid: string) => {
    if (locked || !confirm("Remove this photo?")) return;
    await update((d) => {
      const r = d.rooms.find((x) => x.id === roomId);
      if (r && !d.seal) r.photos = r.photos.filter((p) => p.id !== pid);
    });
  };

  return (
    <div className="stack">
      <Link to={`/t/${t.id}`} className="link">
        ‹ Back to rooms
      </Link>
      <h1>{room.name}</h1>
      {locked && <div className="card small">This report is signed and locked. Photos and notes are read-only.</div>}

      {!locked && (
        <div className="card stack">
          <div className="field">
            Condition
            <div className="segmented" role="group" aria-label="Condition tag">
              {CONDITION_TAGS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`${condition === c ? "active" : ""} cond-${c.replace(/\s+/g, "-").toLowerCase()}`}
                  onClick={() => setCondition(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            Inspector notes
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Small scuff on north wall near outlet" />
          </label>
          <label className="row small">
            <input type="checkbox" checked={useGps} onChange={(e) => setUseGps(e.target.checked)} /> Attach GPS location
            (optional)
          </label>
          <button className="btn primary block big" onClick={() => cameraRef.current?.click()}>
            📷 Take photo
          </button>
          <button className="btn block" onClick={() => libraryRef.current?.click()}>
            Choose from library
          </button>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => onFiles(e.target.files)}
          />
          <input ref={libraryRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
          {status && <div className="muted small">{status}</div>}
        </div>
      )}

      <div className="stack">
        {room.photos.map((p, i) => (
          <figure key={p.id} className="card photo">
            <img src={p.dataUrl} alt={`${room.name} photo ${i + 1}`} loading="lazy" />
            <figcaption className="stack small">
              {locked ? (
                <strong>{p.condition}</strong>
              ) : (
                <select value={p.condition} onChange={(e) => changePhoto(p.id, { condition: e.target.value as ConditionTag })}>
                  {CONDITION_TAGS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
              <div>Captured {formatUtc(p.capturedAtUtc)}</div>
              <div>{formatGps(p.gps)}</div>
              <div>
                Fingerprint <code title={p.sha256}>{shortHash(p.sha256, 16)}</code>
              </div>
              {locked ? (
                p.notes && <div>Notes: {p.notes}</div>
              ) : (
                <input
                  defaultValue={p.notes}
                  placeholder="Notes"
                  onBlur={(e) => e.target.value !== p.notes && changePhoto(p.id, { notes: e.target.value })}
                />
              )}
              {!locked && (
                <button className="link danger" onClick={() => removePhoto(p.id)}>
                  Remove
                </button>
              )}
            </figcaption>
          </figure>
        ))}
      </div>

      {next ? (
        <Link to={`/t/${t.id}/room/${next.id}`} className="btn primary block">
          Next room: {next.name} ›
        </Link>
      ) : (
        <Link to={`/t/${t.id}`} className="btn primary block">
          Finish rooms
        </Link>
      )}
    </div>
  );
}

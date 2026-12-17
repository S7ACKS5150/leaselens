import { Link, useParams } from "react-router-dom";
import { DEPOSIT_RULES_DISCLAIMER, STATE_DEPOSIT_RULES, stateSlug } from "../data/stateDepositRules";

export function StateDetailPage() {
  const { slug } = useParams();
  const s = STATE_DEPOSIT_RULES.find((r) => stateSlug(r) === slug || r.code.toLowerCase() === slug);
  if (!s)
    return (
      <div className="card">
        State not found. <Link to="/states">Back to list</Link>
      </div>
    );
  return (
    <div className="stack">
      <Link to="/states" className="link">
        ‹ All states
      </Link>
      <h1>{s.name} security deposit deadline</h1>
      <div className="card stack">
        <div>
          <div className="muted small">Return / itemization deadline</div>
          <strong className="big-text">{s.returnDeadline}</strong>
        </div>
        <div>
          <div className="muted small">Clock starts</div>
          <div>{s.clockStarts}</div>
        </div>
        <div>
          <div className="muted small">Statute</div>
          <div>{s.statute}</div>
        </div>
        {s.notes.length > 0 && (
          <ul className="small">
            {s.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {s.penalty && (
          <div>
            <div className="muted small">If wrongfully withheld or late</div>
            <div className="small">{s.penalty}</div>
          </div>
        )}
      </div>
      <div className="card small muted">{DEPOSIT_RULES_DISCLAIMER}</div>
      <Link to="/new" className="btn primary block">
        Document a {s.name} move-in with LeaseLens
      </Link>
    </div>
  );
}

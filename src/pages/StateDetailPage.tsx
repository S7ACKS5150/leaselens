import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { STATE_DEPOSIT_RULES, stateSlug } from "../data/stateDepositRules";

export function StateDetailPage() {
  const { slug } = useParams();
  const s = STATE_DEPOSIT_RULES.find((r) => stateSlug(r) === slug || r.code.toLowerCase() === slug);
  // The full guides live at /security-deposits/<state>. Cloudflare 301s /states/<state> there;
  // this covers in-app (client-side) navigation to an old /states/<state> URL.
  useEffect(() => {
    if (s) window.location.replace(`/security-deposits/${stateSlug(s)}`);
  }, [s]);
  if (!s)
    return (
      <div className="card">
        State not found. <Link to="/states">Back to list</Link>
      </div>
    );
  return (
    <div className="card">
      Opening the {s.name} security deposit guide…{" "}
      <a href={`/security-deposits/${stateSlug(s)}`} className="link">
        Continue
      </a>
    </div>
  );
}

import { useEffect, useState } from "react";
import { parseUpgradeReturn, planName, recordPlan, stripUpgradeParams, UPGRADE_MESSAGE } from "../lib/billing";
import type { PaidPlanId } from "../lib/billing";
import { trackEvent } from "../lib/analytics";

/** Shows a thank-you banner when the user returns from Stripe Checkout (?upgraded=1&plan=...). */
export function UpgradeBanner() {
  const [state, setState] = useState<{ show: boolean; plan: PaidPlanId | null }>({ show: false, plan: null });

  useEffect(() => {
    const result = parseUpgradeReturn(window.location.search);
    if (!result.upgraded) return;
    recordPlan(result.plan);
    void trackEvent("checkout_returned", { props: { plan: result.plan ?? "unknown" } });
    setState({ show: true, plan: result.plan });
    window.history.replaceState(window.history.state, "", stripUpgradeParams(window.location.href));
  }, []);

  if (!state.show) return null;
  return (
    <div className="upgrade-banner" role="status">
      <div>
        <strong>{UPGRADE_MESSAGE}</strong>
        {state.plan && <div className="small">Your plan: {planName(state.plan)}</div>}
      </div>
      <button className="banner-close" aria-label="Dismiss" onClick={() => setState({ show: false, plan: null })}>
        ×
      </button>
    </div>
  );
}

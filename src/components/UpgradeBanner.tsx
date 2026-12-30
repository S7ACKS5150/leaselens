import { useEffect, useState } from "react";
import { parseUpgradeReturn, planName, stripUpgradeParams, UPGRADE_MESSAGE } from "../lib/billing";
import type { PaidPlanId } from "../lib/billing";
import { trackEvent } from "../lib/analytics";
import { syncAllLocal } from "../lib/supabaseSync";
import { readPilotOrg, refreshPilotOrg } from "../lib/pilot";

/**
 * Shows a friendly thank-you banner when returning from Stripe Checkout (?upgraded=1&plan=...).
 * Does NOT trust the URL param for paid access — refreshes server-verified archive status instead.
 */
export function UpgradeBanner() {
  const [state, setState] = useState<{ show: boolean; plan: PaidPlanId | null }>({ show: false, plan: null });

  useEffect(() => {
    const result = parseUpgradeReturn(window.location.search);
    if (!result.upgraded) return;
    void trackEvent("checkout_returned", { props: { plan: result.plan ?? "unknown" } });
    // Trigger background server refresh so verified archive badges appear once Stripe webhook settles.
    const org = readPilotOrg();
    if (org) void refreshPilotOrg(org.orgCode);
    void syncAllLocal();
    setState({ show: true, plan: result.plan });
    window.history.replaceState(window.history.state, "", stripUpgradeParams(window.location.href));
  }, []);

  if (!state.show) return null;
  return (
    <div className="upgrade-banner" role="status">
      <div>
        <strong>{UPGRADE_MESSAGE}</strong>
        {state.plan && <div className="small">Checkout completed for: {planName(state.plan)}</div>}
      </div>
      <button className="banner-close" aria-label="Dismiss" onClick={() => setState({ show: false, plan: null })}>
        ×
      </button>
    </div>
  );
}

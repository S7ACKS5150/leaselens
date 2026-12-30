import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { getRole, setRole } from "../lib/storage";
import type { Role } from "../types";
import { RoleContext } from "./roleContext";
import { UpgradeBanner } from "./UpgradeBanner";
import { PLAN_CHANGED_EVENT, planName, readStoredPlan } from "../lib/billing";
import type { PlanId } from "../lib/billing";
import { trackSourceLanding } from "../lib/analytics";

export function Layout() {
  const [role, setRoleState] = useState<Role>(getRole());
  const navigate = useNavigate();
  const location = useLocation();
  const [plan, setPlan] = useState<PlanId>(() => readStoredPlan()?.plan ?? "free");
  useEffect(() => setRole(role), [role]);
  useEffect(() => {
    const sync = () => setPlan(readStoredPlan()?.plan ?? "free");
    sync();
    window.addEventListener(PLAN_CHANGED_EVENT, sync);
    return () => window.removeEventListener(PLAN_CHANGED_EVENT, sync);
  }, [location.pathname]);
  useEffect(() => {
    trackSourceLanding(location.search, location.pathname);
  }, [location.pathname, location.search]);
  const planLabel = planName(plan)
    .replace(" (Landlords & PMCs)", "")
    .replace("Single ", "")
    .replace("Full ", "");

  return (
    <RoleContext.Provider value={{ role, setRole: setRoleState }}>
      <div className="app">
        <header className="topbar">
          <button className="brand" onClick={() => navigate("/")} aria-label="LeaseLens home">
            <img src="/icon-192.png" alt="" width={28} height={28} />
            <span>LeaseLens</span>
          </button>
          <div className="topbar-right">
          <NavLink to="/pricing" className="plan-link" aria-label="Pricing and upgrade">
            {planLabel}
          </NavLink>
          <div className="role-switch" role="group" aria-label="Your role">
            <button className={role === "tenant" ? "active" : ""} onClick={() => setRoleState("tenant")}>
              Renter
            </button>
            <button className={role === "landlord" ? "active" : ""} onClick={() => setRoleState("landlord")}>
              Landlord
            </button>
          </div>
          </div>
        </header>
        <UpgradeBanner />
        <main className="content">
          <Outlet />
        </main>
        <nav className="tabbar" aria-label="Main">
          <NavLink to="/" end>
            Turnovers
          </NavLink>
          <NavLink to="/new">New</NavLink>
          <NavLink to="/join">Join</NavLink>
          <NavLink to="/states">State Rules</NavLink>
          <NavLink to="/pricing">Pricing</NavLink>
        </nav>
      </div>
    </RoleContext.Provider>
  );
}

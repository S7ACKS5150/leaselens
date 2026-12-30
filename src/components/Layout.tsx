import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { getRole, setRole } from "../lib/storage";
import type { Role } from "../types";
import { RoleContext } from "./roleContext";
import { UpgradeBanner } from "./UpgradeBanner";
import { trackSourceLanding } from "../lib/analytics";
import { isActivePortfolioOrg, PILOT_CHANGED_EVENT, readPilotOrg, type PilotOrg } from "../lib/pilot";

export function Layout() {
  const [role, setRoleState] = useState<Role>(getRole());
  const navigate = useNavigate();
  const location = useLocation();
  const [pilot, setPilot] = useState<PilotOrg | null>(() => readPilotOrg());
  useEffect(() => setRole(role), [role]);
  useEffect(() => {
    const sync = () => setPilot(readPilotOrg());
    sync();
    window.addEventListener(PILOT_CHANGED_EVENT, sync);
    return () => window.removeEventListener(PILOT_CHANGED_EVENT, sync);
  }, [location.pathname]);
  useEffect(() => {
    trackSourceLanding(location.search, location.pathname);
  }, [location.pathname, location.search]);

  const portfolioActive = isActivePortfolioOrg(pilot);

  return (
    <RoleContext.Provider value={{ role, setRole: setRoleState }}>
      <div className="app">
        <header className="topbar">
          <button className="brand" onClick={() => navigate("/")} aria-label="LeaseLens home">
            <img src="/icon-192.png" alt="" width={28} height={28} />
            <span>LeaseLens</span>
          </button>
          <div className="topbar-right">
            <NavLink to="/archive" className="plan-link" aria-label="Cloud Archive">
              {portfolioActive ? "Portfolio" : "Archive"}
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

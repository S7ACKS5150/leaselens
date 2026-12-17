import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { getRole, setRole } from "../lib/storage";
import type { Role } from "../types";
import { RoleContext } from "./roleContext";

export function Layout() {
  const [role, setRoleState] = useState<Role>(getRole());
  const navigate = useNavigate();
  useEffect(() => setRole(role), [role]);

  return (
    <RoleContext.Provider value={{ role, setRole: setRoleState }}>
      <div className="app">
        <header className="topbar">
          <button className="brand" onClick={() => navigate("/")} aria-label="LeaseLens home">
            <img src="/icon-192.png" alt="" width={28} height={28} />
            <span>LeaseLens</span>
          </button>
          <div className="role-switch" role="group" aria-label="Your role">
            <button className={role === "tenant" ? "active" : ""} onClick={() => setRoleState("tenant")}>
              Renter
            </button>
            <button className={role === "landlord" ? "active" : ""} onClick={() => setRoleState("landlord")}>
              Landlord
            </button>
          </div>
        </header>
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
        </nav>
      </div>
    </RoleContext.Provider>
  );
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.tsx";
import { startSyncEngine } from "./lib/supabaseSync";
import { onTurnoverSaved } from "./lib/storage";
import { scheduleSync } from "./lib/supabaseSync";

onTurnoverSaved((id) => scheduleSync(id));
startSyncEngine();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* offline support unavailable */
    });
  });
}

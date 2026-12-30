import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { HomePage } from "./pages/HomePage";
import { SetupPage } from "./pages/SetupPage";
import { TurnoverPage } from "./pages/TurnoverPage";
import { RoomPage } from "./pages/RoomPage";
import { ComparePage } from "./pages/ComparePage";
import { SignPage } from "./pages/SignPage";
import { JoinPage } from "./pages/JoinPage";
import { StatesPage } from "./pages/StatesPage";
import { StateDetailPage } from "./pages/StateDetailPage";
import { PricingPage } from "./pages/PricingPage";
import { PilotPage } from "./pages/PilotPage";
import { ArchivePage } from "./pages/ArchivePage";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="new" element={<SetupPage />} />
        <Route path="pilot" element={<PilotPage />} />
        <Route path="archive" element={<ArchivePage />} />
        <Route path="t/:id" element={<TurnoverPage />} />
        <Route path="t/:id/room/:roomId" element={<RoomPage />} />
        <Route path="t/:id/compare" element={<ComparePage />} />
        <Route path="t/:id/sign" element={<SignPage />} />
        <Route path="join" element={<JoinPage />} />
        <Route path="join/:code" element={<JoinPage />} />
        <Route path="states" element={<StatesPage />} />
        <Route path="states/:slug" element={<StateDetailPage />} />
        <Route path="pricing" element={<PricingPage />} />
        <Route path="*" element={<HomePage />} />
      </Route>
    </Routes>
  );
}

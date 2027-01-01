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
import { SampleReportPage } from "./pages/SampleReportPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { TermsPage } from "./pages/TermsPage";
import { ContactPage } from "./pages/ContactPage";
import { AboutPage } from "./pages/AboutPage";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="new" element={<SetupPage />} />
        <Route path="pilot" element={<PilotPage />} />
        <Route path="archive" element={<ArchivePage />} />
        <Route path="sample-report" element={<SampleReportPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="terms" element={<TermsPage />} />
        <Route path="contact" element={<ContactPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="t/:id" element={<TurnoverPage />} />
        <Route path="turnover/:id" element={<TurnoverPage />} />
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

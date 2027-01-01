import { Link } from "react-router-dom";
import { RETENTION_RULE_LINE, TAMPER_EVIDENT_LINE, useDocumentTitle } from "../lib/siteConfig";

export function TermsPage() {
  useDocumentTitle(
    "Terms of Service — LeaseLens",
    "Plain-English terms of service for LeaseLens rental move-in and move-out condition reports.",
  );

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Terms of Service</h1>
        <p className="muted small">Plain English — what LeaseLens does and what it does not do.</p>
      </section>

      <section className="card stack small">
        <h2>What LeaseLens is</h2>
        <p>
          LeaseLens is a tool that helps renters and landlords record rental condition evidence — dated photos, room
          notes, and signatures from both sides — and create a signed PDF report.
        </p>
        <p>{TAMPER_EVIDENT_LINE}</p>
      </section>

      <section className="card stack small">
        <h2>What LeaseLens is not</h2>
        <ul className="plan-features">
          <li>
            <strong>Not legal advice and not a lawyer:</strong> Nothing in the app, PDF reports, or state security
            deposit guides is legal advice. If you have a legal dispute, consult a licensed attorney in your state.
          </li>
          <li>
            <strong>We never hold deposit money:</strong> LeaseLens never holds, collects, transfers, or deducts from
            security deposit money. All paid LeaseLens features are flat fees billed separately through Stripe.
          </li>
          <li>
            <strong>No guaranteed outcome:</strong> LeaseLens records what the parties document, but does not guarantee
            any court, mediation, insurance, or landlord outcome.
          </li>
        </ul>
      </section>

      <section className="card stack small">
        <h2>Codes, backups &amp; your responsibility</h2>
        <p>
          LeaseLens does not use accounts or passwords. Keep your invite code (and organization code, if you use one)
          safe — anyone who has an inspection's invite code can open that inspection.
        </p>
        <p>
          {RETENTION_RULE_LINE} On the Portfolio Plan, reports stay backed up online while your subscription is active
          plus 1 year after cancellation. Free users' local data on their phone is never deleted by LeaseLens.
        </p>
        <p>
          Questions? Visit our <Link to="/contact">Contact</Link> page or read our{" "}
          <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </section>
    </div>
  );
}

import { Link } from "react-router-dom";
import { NEUTRAL_EXPLANATION, TAMPER_EVIDENT_LINE, useDocumentTitle } from "../lib/siteConfig";

export function AboutPage() {
  useDocumentTitle(
    "About — LeaseLens",
    "Why LeaseLens was built: neutral, tamper-evident move-in and move-out photo proof so security deposit disputes become facts.",
  );

  return (
    <div className="stack">
      <section className="hero card">
        <h1>About LeaseLens</h1>
        <p>
          LeaseLens was built as an independent project to solve a simple, frustrating problem: security deposit
          disputes almost always turn into he-said, she-said arguments. {NEUTRAL_EXPLANATION}
        </p>
      </section>

      <section className="card stack small">
        <h2>How it stays honest</h2>
        <p>{TAMPER_EVIDENT_LINE}</p>
        <p className="muted">
          LeaseLens never holds your security deposit money. Your first move-in inspection is free, with no account or
          card required.
        </p>
        <div className="row">
          <Link to="/sample-report" className="btn">
            See a Sample Report
          </Link>
          <Link to="/new?kind=move-in" className="btn primary">
            Start Move-In Inspection
          </Link>
        </div>
      </section>
    </div>
  );
}

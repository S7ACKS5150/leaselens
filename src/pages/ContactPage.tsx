import {
  CONTACT_EMAIL_IS_PLACEHOLDER,
  CONTACT_EMAIL_PLACEHOLDER,
  useDocumentTitle,
} from "../lib/siteConfig";

export function ContactPage() {
  useDocumentTitle(
    "Contact — LeaseLens",
    "How to contact LeaseLens for questions, online backup help, or data deletion requests.",
  );

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Contact</h1>
        <p>Have a question about an inspection, a saved online backup, or deleting your data?</p>
      </section>

      <section className="card stack small">
        <h2>Email</h2>
        <p className="big-text">
          <strong>{CONTACT_EMAIL_PLACEHOLDER}</strong>
        </p>
        {CONTACT_EMAIL_IS_PLACEHOLDER && (
          <p className="muted">
            Note: this is a placeholder contact address while our dedicated support inbox is being set up.
          </p>
        )}
        <p className="muted">
          If you're writing about a specific inspection or a data deletion request, include the inspection's 8-character
          invite code (or your organization code). Please never send payment card numbers by email.
        </p>
      </section>
    </div>
  );
}

import { Link } from "react-router-dom";
import {
  CONTACT_EMAIL_IS_PLACEHOLDER,
  CONTACT_EMAIL_PLACEHOLDER,
  RETENTION_RULE_LINE,
  useDocumentTitle,
} from "../lib/siteConfig";

export function PrivacyPage() {
  useDocumentTitle(
    "Privacy Policy — LeaseLens",
    "Plain-English privacy policy explaining what LeaseLens collects, what stays on your phone, what syncs online, and how to delete your data.",
  );

  return (
    <div className="stack">
      <section className="hero card">
        <h1>Privacy Policy</h1>
        <p className="muted small">Plain English — what LeaseLens collects, where it lives, and how you control it.</p>
      </section>

      <section className="card stack small">
        <h2>What LeaseLens collects</h2>
        <ul className="plan-features">
          <li>
            <strong>Inspection photos &amp; notes:</strong> the room photos you take or pick from your phone, their
            condition tags, timestamps, and notes you type.
          </li>
          <li>
            <strong>Optional GPS location:</strong> latitude, longitude, and accuracy are attached to a photo only if
            you leave "Attach GPS location" checked and allow your browser to share location.
          </li>
          <li>
            <strong>Names, property info &amp; optional emails:</strong> the property address, unit, lease dates,
            renter and landlord names, and optional email addresses you enter on an inspection.
          </li>
          <li>
            <strong>Signatures:</strong> the signatures drawn when either side signs an inspection, plus the date and
            time signed.
          </li>
          <li>
            <strong>Optional multi-unit pilot details:</strong> company name, number of units managed, and an optional
            work email if you start a landlord pilot.
          </li>
          <li>
            <strong>Anonymous usage counts:</strong> basic counts of app actions (such as starting an inspection,
            downloading a PDF, or viewing the pricing page) tied only to a random device ID stored in your browser. We
            do not collect names, emails, addresses, photos, or IP addresses in these counts.
          </li>
        </ul>
      </section>

      <section className="card stack small">
        <h2>What stays on your phone vs. what goes online</h2>
        <p>
          <strong>On your phone:</strong> Every inspection is saved locally in your phone's browser storage so it works
          offline. LeaseLens never deletes or expires free users' local data on their phone.
        </p>
        <p>
          <strong>Online sync for sharing &amp; signing:</strong> When your phone is online, your inspection details
          (property info, names, room notes, photos, GPS if attached, signatures, and lock fingerprint) sync to our
          online servers so you can share the inspection with the other person using your invite code and both sides can
          review and sign. Only someone with that inspection's unique invite code (or your team's organization code) can
          open it.
        </p>
        <p>
          <strong>Paid online backup:</strong> {RETENTION_RULE_LINE} On the Portfolio Plan, reports stay backed up
          online while your subscription is active plus 1 year after cancellation. Paid backup lets you restore your
          signed report and photos on any device using your invite code or organization code.
        </p>
        <p>
          <strong>Payments:</strong> Payments are processed by Stripe. LeaseLens never sees or stores your payment card
          number, and never holds your security deposit money.
        </p>
      </section>

      <section className="card stack small">
        <h2>We never sell your data</h2>
        <p>
          LeaseLens never sells, rents, or trades your photos, personal details, or contact information to third
          parties or advertisers.
        </p>
      </section>

      <section className="card stack small">
        <h2>How to delete your data</h2>
        <p>
          <strong>On your phone:</strong> Open <Link to="/">My Inspections</Link>, tap <strong>Manage</strong>, and
          delete any inspection stored on your device.
        </p>
        <p>
          <strong>On our servers:</strong> To request deletion of synced or backed-up inspection data from our servers,
          email us with your invite code (or organization code) at{" "}
          <strong>{CONTACT_EMAIL_PLACEHOLDER}</strong>.
          {CONTACT_EMAIL_IS_PLACEHOLDER && (
            <span className="muted"> (Placeholder address — will be updated once our support inbox is live.)</span>
          )}
        </p>
      </section>
    </div>
  );
}

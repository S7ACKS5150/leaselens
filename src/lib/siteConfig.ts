import { useEffect } from "react";

/**
 * Placeholder contact email until a real support inbox is connected.
 * Change this single constant to update the Contact and Privacy Policy pages.
 */
export const CONTACT_EMAIL_PLACEHOLDER = "support@[your-domain] (coming soon)";
export const CONTACT_EMAIL_IS_PLACEHOLDER = true;

export const DEFAULT_TITLE = "LeaseLens — Move-In & Move-Out Photo Proof to Protect Your Deposit";
export const DEFAULT_DESCRIPTION =
  "Take guided move-in and move-out photos, have both sides sign, and get a dated PDF report that shows the rental's condition. First inspection free.";

export const TAMPER_EVIDENT_LINE =
  "Each photo is fingerprinted when taken. If a photo is changed later, the fingerprint won't match.";

export const RETENTION_RULE_LINE = "Paid reports are backed up online for 5 years.";

export const NEUTRAL_EXPLANATION =
  "LeaseLens is neutral — we're not on the renter's side or the landlord's side. We just record the facts, so neither side can argue about them later.";

export function useDocumentTitle(title: string, description?: string) {
  useEffect(() => {
    document.title = title;
    if (description) {
      let meta = document.querySelector('meta[name="description"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "description");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", description);
    }
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [title, description]);
}

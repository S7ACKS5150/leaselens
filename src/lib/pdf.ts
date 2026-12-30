import { jsPDF } from "jspdf";
import type { EvidencePhoto, Room, Turnover } from "../types";
import { kindLabel, roleLabel } from "../types";
import { formatUtc } from "./ids";
import { formatGps } from "./image";
import { STATE_DEPOSIT_RULES } from "../data/stateDepositRules";

const NAVY: [number, number, number] = [15, 61, 92];
const GOLD: [number, number, number] = [214, 150, 32];
const GRAY: [number, number, number] = [90, 100, 110];

export const SITE_ORIGIN = "https://leaselens.leaselens-app.workers.dev";
export const PDF_FOOTER_PILOT = "Verified by LeaseLens — Try 10 free unit turnovers: leaselens.leaselens-app.workers.dev/pilot?src=pdf";
export const PDF_FOOTER_RENTER = "Verified by LeaseLens — Start a free move-in inspection: leaselens.leaselens-app.workers.dev/new?src=pdf";
export const PDF_FOOTER = PDF_FOOTER_PILOT;

export function pdfFooterTarget(t: Pick<Turnover, "createdBy">): { text: string; url: string } {
  if (t.createdBy === "tenant") {
    return {
      text: PDF_FOOTER_RENTER,
      url: `${SITE_ORIGIN}/new?src=pdf`,
    };
  }
  return {
    text: PDF_FOOTER_PILOT,
    url: `${SITE_ORIGIN}/pilot?src=pdf`,
  };
}

const PAGE_W = 612; // US Letter, pt
const PAGE_H = 792;
const M = 40;
const FOOTER_Y = PAGE_H - 26;

class Doc {
  pdf = new jsPDF({ unit: "pt", format: "letter", compress: true });
  y = M;

  ensure(h: number) {
    if (this.y + h > FOOTER_Y - 14) {
      this.pdf.addPage();
      this.y = M;
    }
  }

  heading(text: string) {
    this.ensure(30);
    this.pdf.setFont("helvetica", "bold").setFontSize(13).setTextColor(...NAVY);
    this.pdf.text(text, M, this.y + 12);
    this.pdf.setDrawColor(...GOLD).setLineWidth(1.2).line(M, this.y + 17, PAGE_W - M, this.y + 17);
    this.y += 28;
  }

  kv(label: string, value: string) {
    this.pdf.setFontSize(9.5);
    const lines = this.pdf.splitTextToSize(value || "—", PAGE_W - M * 2 - 130) as string[];
    this.ensure(lines.length * 12 + 3);
    this.pdf.setFont("helvetica", "bold").setTextColor(...GRAY).text(label, M, this.y + 9);
    this.pdf.setFont("helvetica", "normal").setTextColor(20, 20, 20).text(lines, M + 130, this.y + 9);
    this.y += lines.length * 12 + 3;
  }

  small(text: string, x: number, color: [number, number, number] = GRAY) {
    this.pdf.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...color);
    this.pdf.text(text, x, this.y);
  }
}

function conditionColor(c: EvidencePhoto["condition"]): [number, number, number] {
  if (c === "Good") return [27, 128, 74];
  if (c === "Pre-existing Wear") return [184, 124, 16];
  return [190, 48, 48];
}

function drawPhoto(d: Doc, p: EvidencePhoto, x: number, y: number, w: number, h: number) {
  try {
    d.pdf.addImage(p.dataUrl, "JPEG", x, y, w, h, undefined, "FAST");
  } catch {
    d.pdf.setDrawColor(200).rect(x, y, w, h);
  }
  d.pdf.setDrawColor(210).setLineWidth(0.5).rect(x, y, w, h);
}

function roomSummary(room: Room): string {
  const counts = { Good: 0, "Pre-existing Wear": 0, "Damage Noted": 0 } as Record<string, number>;
  room.photos.forEach((p) => (counts[p.condition] += 1));
  return `${room.photos.length} photo${room.photos.length === 1 ? "" : "s"} · Good ${counts.Good} · Pre-existing Wear ${counts["Pre-existing Wear"]} · Damage Noted ${counts["Damage Noted"]}`;
}

export function pdfFileName(t: Turnover): string {
  const safe = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `LeaseLens-${kindLabel(t.kind).replace("-", "")}-${safe(t.propertyAddress)}${t.unit ? "-" + safe(t.unit) : ""}.pdf`;
}

export async function buildConditionReportPdf(t: Turnover, moveIn?: Turnover | null): Promise<jsPDF> {
  const d = new Doc();
  const pdf = d.pdf;

  // Header band
  pdf.setFillColor(...NAVY).rect(0, 0, PAGE_W, 78, "F");
  pdf.setFont("helvetica", "bold").setFontSize(22).setTextColor(255, 255, 255).text("LeaseLens", M, 36);
  pdf.setFont("helvetica", "normal").setFontSize(12).text(`${kindLabel(t.kind)} Condition Report`, M, 56);
  pdf.setFontSize(8.5).setTextColor(220, 230, 240);
  pdf.text(t.seal ? "SEALED — dual signed" : "DRAFT — not yet dual signed", PAGE_W - M, 36, { align: "right" });
  pdf.text(`Generated ${formatUtc(new Date().toISOString())}`, PAGE_W - M, 50, { align: "right" });
  pdf.text(`Report ID ${t.id.slice(0, 8).toUpperCase()}`, PAGE_W - M, 64, { align: "right" });
  d.y = 96;

  d.heading("Property & Parties");
  d.kv("Property address", t.propertyAddress);
  d.kv("Unit", t.unit || "—");
  const st = STATE_DEPOSIT_RULES.find((s) => s.code === t.stateCode);
  d.kv("State", st ? `${st.name} (${st.code})` : t.stateCode || "—");
  d.kv("Lease start", t.leaseStart || "—");
  d.kv("Lease end", t.leaseEnd || "—");
  d.kv("Landlord / PMC", `${t.landlordName}${t.landlordEmail ? " · " + t.landlordEmail : ""}`);
  d.kv("Tenant", `${t.tenantName}${t.tenantEmail ? " · " + t.tenantEmail : ""}`);
  d.kv("Turnover type", kindLabel(t.kind));
  d.kv("Created (UTC)", formatUtc(t.createdAtUtc));
  if (t.kind === "move-out" && moveIn) d.kv("Compared to move-in", `${moveIn.id.slice(0, 8).toUpperCase()} (${formatUtc(moveIn.createdAtUtc)})`);
  d.y += 8;

  // Summary table
  d.heading("Room Summary");
  for (const r of t.rooms) d.kv(r.name, roomSummary(r));
  d.y += 8;

  // Room details
  d.heading("Room-by-Room Findings");
  const thumbW = 150;
  for (const room of t.rooms) {
    d.ensure(40);
    pdf.setFont("helvetica", "bold").setFontSize(11).setTextColor(...NAVY).text(room.name, M, d.y + 10);
    d.y += 18;
    if (room.photos.length === 0) {
      pdf.setFont("helvetica", "italic").setFontSize(9).setTextColor(...GRAY).text("No photos captured for this room.", M, d.y + 8);
      d.y += 18;
      continue;
    }
    for (let i = 0; i < room.photos.length; i++) {
      const p = room.photos[i];
      const thumbH = Math.min(150, Math.round((thumbW * p.height) / Math.max(1, p.width)));
      const blockH = Math.max(thumbH, 78) + 12;
      d.ensure(blockH);
      const top = d.y;
      drawPhoto(d, p, M, top, thumbW, thumbH);
      const tx = M + thumbW + 12;
      let ty = top + 10;
      pdf.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(...conditionColor(p.condition));
      pdf.text(`#${i + 1}  ${p.condition}`, tx, ty);
      ty += 13;
      pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(30, 30, 30);
      pdf.text(`Captured: ${formatUtc(p.capturedAtUtc)}`, tx, ty);
      ty += 11;
      pdf.text(`GPS: ${formatGps(p.gps)}`, tx, ty);
      ty += 11;
      pdf.text(`Captured by: ${roleLabel(p.capturedBy)}`, tx, ty);
      ty += 11;
      pdf.setFont("courier", "normal").setFontSize(7).setTextColor(...GRAY);
      pdf.text(`SHA-256: ${p.sha256.slice(0, 32)}`, tx, ty);
      ty += 9;
      pdf.text(`         ${p.sha256.slice(32)}`, tx, ty);
      ty += 12;
      if (p.notes) {
        pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(30, 30, 30);
        const lines = pdf.splitTextToSize(`Notes: ${p.notes}`, PAGE_W - M - tx) as string[];
        pdf.text(lines, tx, ty);
        ty += lines.length * 10;
      }
      d.y = Math.max(top + thumbH, ty) + 12;
    }

    // Move-out comparison strip
    if (t.kind === "move-out" && moveIn) {
      const mi = moveIn.rooms.find((r) => r.name.toLowerCase() === room.name.toLowerCase());
      d.ensure(30);
      pdf.setFont("helvetica", "bold").setFontSize(9).setTextColor(...NAVY);
      pdf.text(`Move-in reference for ${room.name}: ${mi ? roomSummary(mi) : "no matching move-in room"}`, M, d.y + 8);
      d.y += 16;
      if (mi && mi.photos.length) {
        const w = 110;
        const h = 82;
        const perRow = Math.floor((PAGE_W - 2 * M) / (w + 8));
        for (let j = 0; j < mi.photos.length; j += perRow) {
          d.ensure(h + 18);
          mi.photos.slice(j, j + perRow).forEach((p, k) => {
            const x = M + k * (w + 8);
            drawPhoto(d, p, x, d.y, w, h);
            pdf.setFont("helvetica", "normal").setFontSize(7).setTextColor(...conditionColor(p.condition));
            pdf.text(`Move-in · ${p.condition}`, x, d.y + h + 9);
          });
          d.y += h + 18;
        }
      }
    }
  }

  // Signatures
  d.ensure(170);
  d.heading("Dual Digital Sign-Off");
  const sigW = (PAGE_W - 2 * M - 20) / 2;
  const sigTop = d.y;
  (["tenant", "landlord"] as const).forEach((role, idx) => {
    const s = t.signatures.find((x) => x.role === role);
    const x = M + idx * (sigW + 20);
    pdf.setFont("helvetica", "bold").setFontSize(10).setTextColor(...NAVY).text(roleLabel(role), x, sigTop + 10);
    pdf.setDrawColor(200).setLineWidth(0.6).rect(x, sigTop + 16, sigW, 70);
    if (s) {
      try {
        pdf.addImage(s.dataUrl, "PNG", x + 4, sigTop + 18, sigW - 8, 66);
      } catch {
        /* ignore */
      }
      pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(30, 30, 30);
      pdf.text(`Signed by: ${s.signerName || "—"}`, x, sigTop + 98);
      pdf.text(`Signed: ${formatUtc(s.signedAtUtc)}`, x, sigTop + 109);
      pdf.setFont("courier", "normal").setFontSize(6.5).setTextColor(...GRAY);
      pdf.text(`Sig SHA-256: ${s.sha256.slice(0, 32)}`, x, sigTop + 120);
      pdf.text(`             ${s.sha256.slice(32)}`, x, sigTop + 128);
    } else {
      pdf.setFont("helvetica", "italic").setFontSize(9).setTextColor(...GRAY).text("Not signed", x + 8, sigTop + 54);
    }
  });
  d.y = sigTop + 142;

  // Seal
  d.ensure(70);
  d.heading("Report Seal");
  if (t.seal) {
    d.kv("Sealed (UTC)", formatUtc(t.seal.sealedAtUtc));
    d.kv("Report SHA-256", t.seal.reportSha256);
  } else {
    d.kv("Status", "Unsealed draft. Both parties must sign to lock and seal this report.");
  }
  d.y += 6;
  pdf.setFont("helvetica", "italic").setFontSize(7.5).setTextColor(...GRAY);
  const disc = pdf.splitTextToSize(
    "LeaseLens records the condition of a rental unit as documented by the parties. Photo hashes (SHA-256) are computed on the capturing device from the original image file. LeaseLens never holds, deducts, or touches security deposit funds. This report is not legal advice.",
    PAGE_W - 2 * M,
  ) as string[];
  d.ensure(disc.length * 9);
  pdf.text(disc, M, d.y + 8);

  // Tappable footer with clickable link annotation on every page
  const footer = pdfFooterTarget(t);
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(...GOLD).setLineWidth(0.8).line(M, FOOTER_Y - 10, PAGE_W - M, FOOTER_Y - 10);
    pdf.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...NAVY);
    pdf.textWithLink(footer.text, M, FOOTER_Y, { url: footer.url });
    pdf.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GRAY).text(`Page ${i} of ${pages}`, PAGE_W - M, FOOTER_Y, { align: "right" });
  }
  return pdf;
}

export async function downloadConditionReportPdf(t: Turnover, moveIn?: Turnover | null): Promise<void> {
  const pdf = await buildConditionReportPdf(t, moveIn);
  pdf.save(pdfFileName(t));
}

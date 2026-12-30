import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";

/** Inflate every FlateDecode stream so drawn text can be asserted. */
function pdfText(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const raw = new TextDecoder("latin1").decode(bytes);
  let out = raw;
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    try {
      out += "\n" + inflateSync(bytes.subarray(start, end)).toString("latin1");
    } catch {
      /* not deflated */
    }
  }
  return out;
}
import { buildConditionReportPdf, PDF_FOOTER_PILOT, PDF_FOOTER_RENTER, pdfFileName, pdfFooterTarget } from "../lib/pdf";
import { sha256Text } from "../lib/hash";
import type { Turnover } from "../types";

// 1x1 JPEG
const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

async function sampleTurnover(createdBy: "landlord" | "tenant"): Promise<Turnover> {
  return {
    id: "pdf-1", inviteCode: "PDFPDF22", kind: "move-in", createdBy, propertyAddress: "9 Pine Rd", unit: "1",
    stateCode: "NY", leaseStart: "2026-02-01", leaseEnd: "2027-01-31", landlordName: "Owner", landlordEmail: "",
    tenantName: "Renter", tenantEmail: "", linkedMoveInId: null,
    rooms: [{ id: "r", name: "Living Room", custom: false, photos: [{
      id: "p", dataUrl: JPEG, width: 1, height: 1, sha256: await sha256Text("x"), originalFileName: "x.jpg", originalBytes: 10,
      capturedAtUtc: "2026-02-01T12:00:00.000Z", gps: null, condition: "Pre-existing Wear", notes: "scuff", capturedBy: "tenant" }] }],
    signatures: [], seal: null, createdAtUtc: "2026-02-01T11:00:00.000Z", updatedAtUtc: "2026-02-01T11:00:00.000Z",
  };
}

describe("PDF condition report", () => {
  it("builds a landlord/PMC PDF with a clickable /pilot?src=pdf footer link annotation", async () => {
    const t = await sampleTurnover("landlord");
    const pdf = await buildConditionReportPdf(t);
    const out = pdfText(pdf.output("arraybuffer"));
    expect(out.startsWith("%PDF")).toBe(true);
    expect(out).toContain("/Subtype /Link");
    expect(out).toContain("/URI (https://leaselens.leaselens-app.workers.dev/pilot?src=pdf)");
    expect(out).toContain("leaselens.leaselens-app.workers.dev/pilot?src=pdf");
    expect(pdfFooterTarget(t).text).toBe(PDF_FOOTER_PILOT);
    expect(pdfFileName(t)).toBe("LeaseLens-MoveIn-9-Pine-Rd-1.pdf");
  });

  it("builds a renter PDF with a clickable /new?src=pdf footer link annotation", async () => {
    const t = await sampleTurnover("tenant");
    const pdf = await buildConditionReportPdf(t);
    const out = pdfText(pdf.output("arraybuffer"));
    expect(out).toContain("/Subtype /Link");
    expect(out).toContain("/URI (https://leaselens.leaselens-app.workers.dev/new?src=pdf)");
    expect(out).toContain("leaselens.leaselens-app.workers.dev/new?src=pdf");
    expect(pdfFooterTarget(t).text).toBe(PDF_FOOTER_RENTER);
  });
});

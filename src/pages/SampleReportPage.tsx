import { Link } from "react-router-dom";
import { TAMPER_EVIDENT_LINE, useDocumentTitle } from "../lib/siteConfig";

interface SamplePhoto {
  id: string;
  room: string;
  caption: string;
  condition: "Good" | "Pre-Existing Wear" | "Damage Noted";
  timestamp: string;
  gps: string;
  notes: string;
  fingerprint: string;
  scene: "living" | "kitchen" | "bedroom" | "bathroom";
}

const SAMPLE_PHOTOS: SamplePhoto[] = [
  {
    id: "P1",
    room: "Living Room",
    caption: "South wall & hardwood floor overview",
    condition: "Pre-Existing Wear",
    timestamp: "Jan 1, 2027 · 10:14 AM MT",
    gps: "39.739200, -104.990300 (±8 m)",
    notes: "Minor 2-inch scuff on south baseboard near closet; hardwood otherwise clean.",
    fingerprint: "a3f9c18e4b2d705691c4e82a0f5b3d719c2e8a4f61b0d93e5c7a1f8b4d2e6c90",
    scene: "living",
  },
  {
    id: "P2",
    room: "Kitchen",
    caption: "Countertops, sink & appliances",
    condition: "Good",
    timestamp: "Jan 1, 2027 · 10:18 AM MT",
    gps: "39.739204, -104.990295 (±9 m)",
    notes: "Stovetop, oven interior, and sink clean; all four burners tested and working.",
    fingerprint: "7b4d2e91f0a6c385e1d9b72c4a8f063e5d1b9a7c2f4e8061d3a5c7b9e2f4081a",
    scene: "kitchen",
  },
  {
    id: "P3",
    room: "Bedroom",
    caption: "North window, blinds & carpet",
    condition: "Good",
    timestamp: "Jan 1, 2027 · 10:22 AM MT",
    gps: "39.739211, -104.990308 (±7 m)",
    notes: "Carpet freshly vacuumed with no stains; window blinds intact and raise smoothly.",
    fingerprint: "4e8c0a2f6d9b1357a9c3e5f7012468abdef0192837465564738291a0b2c4d6e8",
    scene: "bedroom",
  },
  {
    id: "P4",
    room: "Bathroom",
    caption: "Vanity sink & tile grout",
    condition: "Damage Noted",
    timestamp: "Jan 1, 2027 · 10:26 AM MT",
    gps: "39.739198, -104.990312 (±10 m)",
    notes: "Small hairline chip on left rim of porcelain sink basin (present at move-in).",
    fingerprint: "9c1e3b5d7f902468ace013579bdf2468013579acef24680b1d3f5a7c9e02468b",
    scene: "bathroom",
  },
];

function RoomIllustration({ scene, label }: { scene: SamplePhoto["scene"]; label: string }) {
  return (
    <div className="sample-photo-wrap" aria-label={`Sample illustration: ${label}`}>
      <svg viewBox="0 0 400 240" className="sample-svg" role="img" aria-label={`Sample ${label} illustration`}>
        <defs>
          <linearGradient id={`bg-${scene}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e8f0f6" />
            <stop offset="100%" stopColor="#d4e2ec" />
          </linearGradient>
        </defs>
        <rect width="400" height="240" fill={`url(#bg-${scene})`} />
        {/* Floor */}
        <polygon points="0,175 400,175 400,240 0,240" fill="#d8c3a5" />
        <line x1="0" y1="175" x2="400" y2="175" stroke="#8a7459" strokeWidth="2" />
        {/* Baseboard */}
        <rect x="0" y="164" width="400" height="11" fill="#f7f9fb" stroke="#c3d0dc" strokeWidth="1" />

        {scene === "living" && (
          <>
            {/* Window */}
            <rect x="42" y="34" width="96" height="84" rx="3" fill="#ffffff" stroke="#0f3d5c" strokeWidth="3" />
            <line x1="90" y1="34" x2="90" y2="118" stroke="#0f3d5c" strokeWidth="2" />
            <line x1="42" y1="76" x2="138" y2="76" stroke="#0f3d5c" strokeWidth="2" />
            {/* Sofa silhouette */}
            <rect x="175" y="116" width="165" height="44" rx="10" fill="#1b5a82" />
            <rect x="165" y="132" width="185" height="34" rx="8" fill="#0f3d5c" />
            <rect x="175" y="166" width="10" height="12" fill="#5d4631" />
            <rect x="330" y="166" width="10" height="12" fill="#5d4631" />
            {/* Scuff callout on baseboard */}
            <circle cx="95" cy="170" r="14" fill="none" stroke="#be3030" strokeWidth="2.5" strokeDasharray="4 2" />
          </>
        )}

        {scene === "kitchen" && (
          <>
            {/* Upper cabinets */}
            <rect x="35" y="28" width="150" height="58" fill="#ffffff" stroke="#9fb2c2" strokeWidth="2" />
            <line x1="85" y1="28" x2="85" y2="86" stroke="#9fb2c2" strokeWidth="2" />
            <line x1="135" y1="28" x2="135" y2="86" stroke="#9fb2c2" strokeWidth="2" />
            {/* Counter & lower cabinets */}
            <rect x="35" y="118" width="220" height="10" fill="#5d6b78" />
            <rect x="35" y="128" width="220" height="50" fill="#ffffff" stroke="#9fb2c2" strokeWidth="2" />
            {/* Sink faucet */}
            <path d="M 110 118 L 110 100 Q 110 92 120 92 Q 128 92 128 102" fill="none" stroke="#5d6b78" strokeWidth="3" />
            {/* Fridge */}
            <rect x="275" y="42" width="82" height="136" rx="4" fill="#eef4f8" stroke="#9fb2c2" strokeWidth="2" />
            <line x1="275" y1="96" x2="357" y2="96" stroke="#9fb2c2" strokeWidth="2" />
            <line x1="286" y1="62" x2="286" y2="84" stroke="#5d6b78" strokeWidth="3" />
            <line x1="286" y1="108" x2="286" y2="140" stroke="#5d6b78" strokeWidth="3" />
          </>
        )}

        {scene === "bedroom" && (
          <>
            {/* Window with blinds */}
            <rect x="230" y="34" width="115" height="86" rx="3" fill="#ffffff" stroke="#0f3d5c" strokeWidth="3" />
            {[46, 58, 70, 82, 94, 106].map((y) => (
              <line key={y} x1="234" y1={y} x2="341" y2={y} stroke="#c3d0dc" strokeWidth="2" />
            ))}
            {/* Bed */}
            <rect x="36" y="106" width="16" height="72" rx="3" fill="#5d4631" />
            <rect x="52" y="130" width="150" height="36" rx="6" fill="#1b5a82" />
            <rect x="56" y="120" width="44" height="16" rx="6" fill="#ffffff" stroke="#c3d0dc" strokeWidth="1.5" />
            <rect x="52" y="166" width="150" height="12" fill="#5d4631" />
          </>
        )}

        {scene === "bathroom" && (
          <>
            {/* Mirror */}
            <rect x="135" y="26" width="130" height="78" rx="6" fill="#f7fbff" stroke="#0f3d5c" strokeWidth="3" />
            <line x1="155" y1="40" x2="180" y2="65" stroke="#c3d0dc" strokeWidth="2" />
            {/* Vanity */}
            <rect x="115" y="122" width="170" height="12" fill="#eef4f8" stroke="#9fb2c2" strokeWidth="2" />
            <rect x="125" y="134" width="150" height="44" fill="#ffffff" stroke="#9fb2c2" strokeWidth="2" />
            {/* Faucet */}
            <path d="M 200 122 L 200 110 Q 200 104 208 104" fill="none" stroke="#5d6b78" strokeWidth="3" />
            {/* Chip callout */}
            <circle cx="152" cy="126" r="13" fill="none" stroke="#be3030" strokeWidth="2.5" strokeDasharray="4 2" />
          </>
        )}

        {/* Watermark overlay */}
        <g transform="rotate(-24 200 120)" opacity="0.32">
          <text x="200" y="134" textAnchor="middle" fontSize="54" fontWeight="800" fill="#0f3d5c" letterSpacing="8">
            SAMPLE
          </text>
        </g>
        <rect x="10" y="10" width="84" height="24" rx="6" fill="#f5b840" />
        <text x="52" y="26" textAnchor="middle" fontSize="12" fontWeight="800" fill="#14202b" letterSpacing="1">
          SAMPLE
        </text>
      </svg>
    </div>
  );
}

export function SampleReportPage() {
  useDocumentTitle(
    "Sample Inspection Report — LeaseLens",
    "See a realistic watermarked sample of a LeaseLens move-in PDF inspection report with room photos, condition notes, both signatures, and photo fingerprints.",
  );

  return (
    <div className="stack">
      <div className="sample-banner" role="note">
        <strong>SAMPLE REPORT</strong> — Fictional property, names, and illustrations for preview only. No signup
        needed.
      </div>

      <section className="card sample-sheet stack">
        <div className="sample-watermark" aria-hidden="true">
          SAMPLE
        </div>

        <div className="row between">
          <div>
            <div className="small muted">LeaseLens Condition Report</div>
            <h1>Move-In Inspection</h1>
          </div>
          <span className="badge sealed">Signed by both sides</span>
        </div>

        <div className="sample-meta small">
          <div>
            <strong>Property:</strong> 742 Evergreen Terrace, Apt 3B, Springfield, CO 80202
          </div>
          <div>
            <strong>Lease dates:</strong> Jan 1, 2027 → Dec 31, 2027
          </div>
          <div>
            <strong>Renter:</strong> Alex Rivera
          </div>
          <div>
            <strong>Landlord:</strong> Jordan Ellis
          </div>
          <div>
            <strong>Report locked:</strong> Jan 1, 2027 · 10:34 AM MT · 4 rooms · 4 photos · 2/2 signatures
          </div>
        </div>

        <h2>Room-by-Room Photos &amp; Notes</h2>
        <div className="stack">
          {SAMPLE_PHOTOS.map((p) => (
            <article key={p.id} className="sample-room stack small">
              <div className="row between">
                <strong>
                  {p.room} — {p.caption}
                </strong>
                <span className={`cond-text-${p.condition.replace(/\s+/g, "-").toLowerCase()}`}>{p.condition}</span>
              </div>
              <RoomIllustration scene={p.scene} label={p.room} />
              <div>
                <strong>Notes:</strong> {p.notes}
              </div>
              <div className="muted">
                Taken: {p.timestamp} · GPS: {p.gps}
              </div>
              <div className="muted">
                Photo fingerprint: <code className="hash">{p.fingerprint.slice(0, 16)}…</code>
              </div>
            </article>
          ))}
        </div>

        <h2>Signatures (Both Sides)</h2>
        <div className="grid2">
          <div className="sample-sig-box small">
            <div className="muted">Renter</div>
            <svg viewBox="0 0 220 70" className="sample-sig-svg" role="img" aria-label="Sample signature for Alex Rivera">
              <path
                d="M 16 50 C 26 16, 40 18, 44 48 M 22 38 L 46 36 M 56 20 L 54 50 M 64 42 C 74 30, 82 48, 70 48 C 82 48, 94 32, 102 46 M 118 22 L 116 50 M 118 24 C 136 20, 138 38, 120 38 L 138 50 M 146 42 C 154 34, 162 48, 174 38 C 184 32, 194 46, 204 40"
                fill="none"
                stroke="#0f3d5c"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <strong>Alex Rivera</strong>
            <div className="muted">Signed Jan 1, 2027 · 10:31 AM MT</div>
          </div>
          <div className="sample-sig-box small">
            <div className="muted">Landlord</div>
            <svg viewBox="0 0 220 70" className="sample-sig-svg" role="img" aria-label="Sample signature for Jordan Ellis">
              <path
                d="M 24 22 L 46 20 M 38 22 L 34 48 C 32 56, 20 56, 18 48 M 50 42 C 56 32, 68 38, 62 46 C 56 50, 48 46, 50 42 M 72 34 L 74 48 M 74 38 C 82 32, 92 48, 100 44 M 118 22 L 116 48 M 118 22 L 136 22 M 117 35 L 132 35 M 116 48 L 138 48 M 148 22 L 146 48 M 158 22 L 156 48 M 168 36 C 178 30, 192 48, 204 38"
                fill="none"
                stroke="#0f3d5c"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <strong>Jordan Ellis</strong>
            <div className="muted">Signed Jan 1, 2027 · 10:33 AM MT</div>
          </div>
        </div>

        <h2>Photo Fingerprints (Tamper-Evident List)</h2>
        <p className="muted small">{TAMPER_EVIDENT_LINE}</p>
        <div className="stack small">
          {SAMPLE_PHOTOS.map((p) => (
            <div key={p.id} className="sample-fp-row">
              <strong>
                {p.id} · {p.room}
              </strong>
              <code className="hash">{p.fingerprint}</code>
            </div>
          ))}
          <div className="sample-fp-row">
            <strong>Combined Report Fingerprint</strong>
            <code className="hash">e1a7f4c890b2d63518f0a4c7e92b5d1083c6a9f2d4b7e1058c3a6f9d2b4e7019</code>
          </div>
        </div>
      </section>

      <div className="stack">
        <a href="/leaselens-sample-report.pdf" className="btn block" target="_blank" rel="noopener">
          Open the sample report as a PDF
        </a>
        <Link to="/new?kind=move-in" className="btn primary block big">
          Start Move-In Inspection
        </Link>
        <Link to="/pricing" className="btn block">
          See Prices
        </Link>
      </div>
    </div>
  );
}

// Build-time generator: turns content/security-deposits/*.md into prerendered static HTML
// in dist/, plus the /security-deposits index, sitemap.xml and robots.txt.
// Plain ESM so it runs with `node` and can be imported from vitest.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_URL = "https://leaselens.leaselens-app.workers.dev";
export const MOVE_IN_PATH = "/new";

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Parse the leading --- frontmatter block (simple key: "value" lines). */
export function parseFrontmatter(src) {
  const text = src.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) throw new Error("missing frontmatter");
  const data = {};
  for (const line of m[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) throw new Error("bad frontmatter line: " + line);
    let v = kv[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    data[kv[1]] = v;
  }
  return { data, body: text.slice(m[0].length) };
}

function safeHref(href) {
  const h = href.trim();
  if (/^(https?:\/\/|\/|#|mailto:)/i.test(h)) return h;
  return "#";
}

/** Inline markdown: links, bold, italics, code. Input is raw text; output is escaped HTML. */
export function renderInline(text) {
  // Tokenise links first so underscores inside URLs are never treated as emphasis.
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*|`([^`]+)`/g;
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out += escapeHtml(text.slice(last, m.index));
    if (m[1] !== undefined) {
      const href = safeHref(m[2]);
      const external = /^https?:\/\//i.test(href) && !href.startsWith(SITE_URL);
      const local = href.startsWith(SITE_URL) ? href.slice(SITE_URL.length) || "/" : href;
      out += '<a href="' + escapeHtml(local) + '"' + (external ? ' rel="noopener"' : "") + ">" + renderInline(m[1]) + "</a>";
    } else if (m[3] !== undefined) {
      out += "<strong>" + renderInline(m[3]) + "</strong>";
    } else if (m[4] !== undefined) {
      out += "<em>" + renderInline(m[4]) + "</em>";
    } else if (m[5] !== undefined) {
      out += "<code>" + escapeHtml(m[5]) + "</code>";
    }
    last = m.index + m[0].length;
  }
  out += escapeHtml(text.slice(last));
  return out;
}

function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function plainText(md) {
  return md
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Block markdown -> HTML. Supports h1-h4, paragraphs, unordered and ordered lists, and horizontal rules.
 * Returns { html, h1, faqs } where faqs are { q, a } pairs from the "Frequently asked questions" section.
 */
export function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let para = [];
  let list = null;
  let h1 = null;
  const faqs = [];
  let inFaq = false;
  let faqLevel = 0;
  let faqCur = null;

  const flushPara = () => {
    if (para.length) {
      const text = para.join(" ");
      out.push("<p>" + renderInline(text) + "</p>");
      if (faqCur) faqCur.a.push(plainText(text));
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      out.push("<" + list.type + ">" + list.items.map((i) => "<li>" + renderInline(i) + "</li>").join("") + "</" + list.type + ">");
      if (faqCur) faqCur.a.push(list.items.map(plainText).join("; "));
      list = null;
    }
  };
  const flushFaq = () => {
    if (faqCur) {
      faqs.push({ q: plainText(faqCur.q), a: faqCur.a.join(" ").trim() });
      faqCur = null;
    }
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      flushList();
      const level = h[1].length;
      const text = h[2].trim();
      if (level === 1 && h1 === null) {
        h1 = plainText(text);
        out.push("<h1>" + renderInline(text) + "</h1>");
        continue;
      }
      if (level <= 2) {
        flushFaq();
        inFaq = /^frequently asked questions$/i.test(plainText(text));
        faqLevel = level;
      } else if (inFaq && level === faqLevel + 1) {
        flushFaq();
        faqCur = { q: text, a: [] };
      }
      out.push("<h" + level + ' id="' + slugifyHeading(text) + '">' + renderInline(text) + "</h" + level + ">");
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      flushPara();
      flushList();
      out.push("<hr />");
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (ul) {
      flushPara();
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(ul[1]);
      continue;
    }
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ol) {
      flushPara();
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(ol[1]);
      continue;
    }
    if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += " " + line.trim();
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  flushFaq();
  return { html: out.join("\n"), h1, faqs };
}

/** Load and validate all guides in a directory. */
export function loadGuides(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  return files.map((f) => {
    const { data, body } = parseFrontmatter(readFileSync(join(dir, f), "utf8"));
    const stateSlug = f.replace(/\.md$/, "");
    const slug = data.slug || "";
    if (slug !== "/security-deposits/" + stateSlug) throw new Error(f + ": slug " + slug + " does not match file name");
    if (!data.title || !data.meta_description) throw new Error(f + ": missing title or meta_description");
    return { title: data.title, description: data.meta_description, slug, stateSlug, body, file: f };
  });
}

const CSS = `
:root{--navy:#0f3d5c;--navy-2:#1b5a82;--gold:#f5b840;--bg:#f4f7fa;--card:#fff;--text:#14202b;--muted:#5d6b78;--border:#dbe3ea;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--text);background:var(--bg);-webkit-text-size-adjust:100%}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:var(--bg)}
a{color:var(--navy-2)}
.page{max-width:720px;margin:0 auto;min-height:100dvh;display:flex;flex-direction:column;background:var(--bg);box-shadow:0 0 24px rgba(0,0,0,.06)}
.topbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(10px + env(safe-area-inset-top)) 14px 10px;background:var(--navy);color:#fff}
.brand{display:flex;align-items:center;gap:8px;color:#fff;font-weight:700;font-size:18px;text-decoration:none}
.brand img{border-radius:7px}
.topnav{display:flex;gap:14px}.topnav a{color:#dbe7f0;text-decoration:none;font-size:14px;font-weight:500}
.content{flex:1;padding:14px 14px calc(28px + env(safe-area-inset-bottom))}
.crumbs{font-size:13px;color:var(--muted);margin:2px 0 8px}.crumbs a{text-decoration:none}
h1{font-size:24px;margin:4px 0 8px;line-height:1.25;color:var(--navy)}
h2{font-size:19px;margin:22px 0 6px;line-height:1.3}
h3{font-size:16px;margin:16px 0 4px;line-height:1.35}
p,li{line-height:1.55}p{margin:8px 0}
ul,ol{padding-left:22px;margin:8px 0}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:14px;margin:12px 0}
.hero{background:linear-gradient(160deg,#fff,#eef4f8)}
.muted{color:var(--muted)}.small{font-size:13px}
.btn{display:inline-flex;justify-content:center;align-items:center;min-height:44px;padding:10px 14px;border-radius:12px;border:1px solid var(--border);background:#fff;color:var(--navy);font-weight:600;text-decoration:none}
.btn.primary{background:var(--navy);border-color:var(--navy);color:#fff}
.btn.block{width:100%}
.cta h2{margin-top:0}
.guide-grid{list-style:none;padding:0;margin:8px 0;display:grid;grid-template-columns:1fr;gap:8px}
@media (min-width:560px){.guide-grid{grid-template-columns:1fr 1fr}}
.guide-grid a{display:block;background:var(--card);border:1px solid var(--border);border-radius:14px;padding:12px 14px;text-decoration:none;color:inherit}
.guide-grid strong{color:var(--navy)}
.related{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.related a{background:#fff;border:1px solid var(--border);border-radius:999px;padding:6px 12px;text-decoration:none;font-size:14px}
footer.site{padding:16px 14px;border-top:1px solid var(--border);color:var(--muted);font-size:13px}
footer.site a{margin-right:12px}
hr{border:0;border-top:1px solid var(--border)}
`;

function layout({ title, description, canonical, bodyHtml, jsonLd, ogType }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta name="robots" content="index, follow" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:site_name" content="LeaseLens" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${SITE_URL}/icon-512.png" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="theme-color" content="#0f3d5c" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <style>${CSS}</style>
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
  </head>
  <body>
    <div class="page">
      <header class="topbar">
        <a class="brand" href="/" aria-label="LeaseLens home"><img src="/icon-192.png" alt="" width="28" height="28" /><span>LeaseLens</span></a>
        <nav class="topnav" aria-label="Site"><a href="/security-deposits">State guides</a><a href="/sample-report">Sample</a><a href="/pricing">Prices</a></nav>
      </header>
      <main class="content">
${bodyHtml}
      </main>
      <footer class="site">
        <a href="/">LeaseLens app</a><a href="/sample-report">Sample report</a><a href="/security-deposits">All state guides</a><a href="/pricing">Prices</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="/contact">Contact</a><a href="/about">About</a>
        <p>LeaseLens never holds your security deposit money. Guides are general information, not legal advice.</p>
      </footer>
    </div>
  </body>
</html>
`;
}

function ctaBlock(stateName, sourceTag) {
  const href = sourceTag ? `${MOVE_IN_PATH}?src=${encodeURIComponent(sourceTag)}` : MOVE_IN_PATH;
  return `<section class="card cta hero">
  <h2>Document your ${escapeHtml(stateName)} rental for free</h2>
  <p>Take guided, timestamped, GPS-tagged move-in photos, have both sides sign, and keep a tamper-evident record for move-out.</p>
  <a class="btn primary block" href="${href}">Start your free first move-in inspection</a>
  <p class="small muted">No card required. Manage multiple rentals? <a href="/pilot">Try 10 inspections free</a> or <a href="/pricing">see prices</a>.</p>
</section>`;
}

export function stateNameFromSlug(slug) {
  return slug.split("-").map((w) => (w === "of" ? "of" : w[0].toUpperCase() + w.slice(1))).join(" ");
}

export function renderGuidePage(guide, allGuides) {
  const { html, faqs } = renderMarkdown(guide.body);
  const stateName = stateNameFromSlug(guide.stateSlug);
  const canonical = SITE_URL + guide.slug;
  const idx = allGuides.findIndex((g) => g.stateSlug === guide.stateSlug);
  const related = [];
  for (let d = 1; related.length < 4 && d < allGuides.length; d++) {
    for (const j of [idx - d, idx + d]) {
      if (j >= 0 && j < allGuides.length && related.length < 4) related.push(allGuides[j]);
    }
  }
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">LeaseLens</a> › <a href="/security-deposits">Security deposit guides</a> › ${escapeHtml(stateName)}</nav>
<article class="guide">
${html}
</article>
${ctaBlock(stateName, "guide-" + guide.stateSlug)}
<section class="card">
  <h2>More state security deposit guides</h2>
  <div class="related">${related.map((g) => `<a href="${g.slug}">${escapeHtml(stateNameFromSlug(g.stateSlug))}</a>`).join("")}<a href="/security-deposits">All 50 states + DC</a></div>
</section>`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: guide.title,
      description: guide.description,
      url: canonical,
      mainEntityOfPage: canonical,
      inLanguage: "en-US",
      about: `${stateName} security deposit law`,
      publisher: { "@type": "Organization", name: "LeaseLens", url: SITE_URL + "/", logo: { "@type": "ImageObject", url: SITE_URL + "/icon-512.png" } },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "LeaseLens", item: SITE_URL + "/" },
        { "@type": "ListItem", position: 2, name: "Security deposit guides", item: SITE_URL + "/security-deposits" },
        { "@type": "ListItem", position: 3, name: stateName, item: canonical },
      ],
    },
  ];
  if (faqs.length) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return layout({ title: guide.title, description: guide.description, canonical, bodyHtml: body, jsonLd, ogType: "article" });
}

export function renderIndexPage(guides) {
  const title = "Security Deposit Laws by State: Guides for Renters & Landlords | LeaseLens";
  const description = "Plain-English security deposit guides for all 50 states and DC: deposit limits, return deadlines, deductions, interest, and penalties.";
  const canonical = SITE_URL + "/security-deposits";
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">LeaseLens</a> › Security deposit guides</nav>
<section class="card hero">
  <h1>Security deposit laws by state</h1>
  <p>Plain-English guides to residential security deposit rules in all 50 states and Washington, DC, written for renters, landlords, and property managers.</p>
</section>
<ul class="guide-grid">
${guides.map((g) => `  <li><a href="${g.slug}"><strong>${escapeHtml(stateNameFromSlug(g.stateSlug))}</strong><br /><span class="small muted">${escapeHtml(g.description)}</span></a></li>`).join("\n")}
</ul>
${ctaBlock("rental", "guide-index")}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: title,
    description,
    url: canonical,
    hasPart: guides.map((g) => ({ "@type": "Article", headline: g.title, url: SITE_URL + g.slug })),
  };
  return layout({ title, description, canonical, bodyHtml: body, jsonLd, ogType: "website" });
}

export function renderSitemap(guides) {
  const urls = ["/", "/sample-report", "/pricing", "/pilot", "/archive", "/privacy", "/terms", "/contact", "/about", "/security-deposits", ...guides.map((g) => g.slug)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE_URL}${u}</loc></url>`).join("\n")}
</urlset>
`;
}

export function renderRobots() {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

/** Generate all static guide output into outDir (the Vite dist folder). */
export function buildGuides({ contentDir, outDir }) {
  const guides = loadGuides(contentDir);
  if (guides.length !== 51) throw new Error("expected 51 guides, found " + guides.length);
  mkdirSync(join(outDir, "security-deposits"), { recursive: true });
  for (const g of guides) {
    writeFileSync(join(outDir, "security-deposits", g.stateSlug + ".html"), renderGuidePage(g, guides));
  }
  writeFileSync(join(outDir, "security-deposits.html"), renderIndexPage(guides));
  writeFileSync(join(outDir, "sitemap.xml"), renderSitemap(guides));
  writeFileSync(join(outDir, "robots.txt"), renderRobots());
  return guides;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const outDir = join(root, "dist");
  if (!existsSync(outDir)) throw new Error("dist/ not found; run vite build first");
  const guides = buildGuides({ contentDir: join(root, "content", "security-deposits"), outDir });
  console.log("Generated " + guides.length + " guides, index, sitemap.xml and robots.txt in dist/");
}

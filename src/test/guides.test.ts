import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  SITE_URL,
  buildGuides,
  loadGuides,
  parseFrontmatter,
  renderGuidePage,
  renderInline,
  renderMarkdown,
  renderRobots,
  renderSitemap,
} from "../../scripts/build-guides.mjs";
import { STATE_DEPOSIT_RULES, stateSlug } from "../data/stateDepositRules";

const CONTENT = join(__dirname, "../../content/security-deposits");

describe("markdown guide generator", () => {
  it("parses frontmatter and body", () => {
    const { data, body } = parseFrontmatter('---\ntitle: "A & B"\nslug: "/x"\n---\n\n# Hi\n');
    expect(data.title).toBe("A & B");
    expect(data.slug).toBe("/x");
    expect(body.trim()).toBe("# Hi");
  });

  it("renders inline bold, italics, and links, escaping HTML", () => {
    expect(renderInline("**14 days** and *note* <b>")).toBe("<strong>14 days</strong> and <em>note</em> &lt;b&gt;");
    expect(renderInline("[law](https://example.com/a_b_c)")).toBe('<a href="https://example.com/a_b_c" rel="noopener">law</a>');
    expect(renderInline("[start](https://leaselens.leaselens-app.workers.dev/new)")).toBe('<a href="/new">start</a>');
    expect(renderInline("[x](javascript:alert)")).toBe('<a href="#">x</a>');
  });

  it("renders headings, paragraphs and lists", () => {
    const { html, h1 } = renderMarkdown("# Title\n\nPara one\nstill one\n\n- a\n- b\n\n1. first\n2. second\n");
    expect(h1).toBe("Title");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<p>Para one still one</p>");
    expect(html).toContain("<ul><li>a</li><li>b</li></ul>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
  });

  it("extracts FAQ pairs from the FAQ section only", () => {
    const { faqs } = renderMarkdown(
      "# T\n\n## Rules\n\n### Not a faq\n\nNo.\n\n## Frequently asked questions\n\n### Q1?\n\nA1 **bold**.\n\n### Q2?\n\nA2.\n\n## Sources\n\n- x\n",
    );
    expect(faqs).toEqual([
      { q: "Q1?", a: "A1 bold." },
      { q: "Q2?", a: "A2." },
    ]);
  });

  it("loads all 51 guides with slugs matching the app's state slugs", () => {
    const guides = loadGuides(CONTENT);
    expect(guides).toHaveLength(51);
    const appSlugs = STATE_DEPOSIT_RULES.map(stateSlug).sort();
    expect(guides.map((g) => g.stateSlug).sort()).toEqual(appSlugs);
  });

  it("renders a guide page with server-side title, meta, canonical, OG tags and body", () => {
    const guides = loadGuides(CONTENT);
    const ny = guides.find((g) => g.stateSlug === "new-york")!;
    const html = renderGuidePage(ny, guides);
    expect(html).toContain(`<title>${ny.title.replace(/&/g, "&amp;")}</title>`);
    expect(html).toContain(`<meta name="description" content="${ny.description}"`);
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/security-deposits/new-york" />`);
    expect(html).toContain('property="og:title"');
    expect(html).toContain('name="viewport"');
    expect(html).toContain("<h1>New York Security Deposit Guide</h1>");
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('href="/new?src=guide-new-york">Start your free first move-in inspection</a>');
    expect(html).toContain('href="/security-deposits"');
    expect(html).not.toContain("/src/main.tsx");
  });

  it("builds guide files, the index, sitemap and robots into the output dir", () => {
    const out = mkdtempSync(join(tmpdir(), "ll-guides-"));
    const guides = buildGuides({ contentDir: CONTENT, outDir: out });
    for (const g of guides) {
      const f = join(out, "security-deposits", `${g.stateSlug}.html`);
      expect(existsSync(f)).toBe(true);
      const html = readFileSync(f, "utf8");
      expect(html).toContain(`href="/new?src=guide-${g.stateSlug}"`);
      expect(html).toMatch(/<h1>/);
    }
    const index = readFileSync(join(out, "security-deposits.html"), "utf8");
    for (const g of guides) expect(index).toContain(`href="${g.slug}"`);
    const sitemap = readFileSync(join(out, "sitemap.xml"), "utf8");
    expect(index).toContain('href="/pilot"');
    expect(sitemap.match(/<loc>/g)).toHaveLength(61);
    expect(sitemap).toContain(`<loc>${SITE_URL}/pilot</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/sample-report</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/privacy</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/terms</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/contact</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/about</loc>`);
    expect(sitemap).toContain(`<loc>${SITE_URL}/security-deposits/district-of-columbia</loc>`);
    expect(sitemap).toBe(renderSitemap(guides));
    expect(readFileSync(join(out, "robots.txt"), "utf8")).toBe(renderRobots());
    expect(renderRobots()).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });

  it("has _redirects rules sending every /states/<state> URL to its guide", () => {
    const rules = readFileSync(join(__dirname, "../../public/_redirects"), "utf8");
    for (const s of STATE_DEPOSIT_RULES) {
      const slug = stateSlug(s);
      expect(rules).toContain(`/states/${slug} /security-deposits/${slug} 301`);
      expect(rules).toContain(`/states/${s.code.toLowerCase()} /security-deposits/${slug} 301`);
    }
    expect(rules).not.toMatch(/^\/\*\s/m);
  });
});

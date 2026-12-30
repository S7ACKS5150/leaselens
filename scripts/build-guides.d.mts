export interface Guide {
  title: string;
  description: string;
  slug: string;
  stateSlug: string;
  body: string;
  file: string;
}
export declare const SITE_URL: string;
export declare const MOVE_IN_PATH: string;
export declare function escapeHtml(s: string): string;
export declare function parseFrontmatter(src: string): { data: Record<string, string>; body: string };
export declare function renderInline(text: string): string;
export declare function renderMarkdown(md: string): { html: string; h1: string | null; faqs: { q: string; a: string }[] };
export declare function loadGuides(dir: string): Guide[];
export declare function stateNameFromSlug(slug: string): string;
export declare function renderGuidePage(guide: Guide, allGuides: Guide[]): string;
export declare function renderIndexPage(guides: Guide[]): string;
export declare function renderSitemap(guides: Guide[]): string;
export declare function renderRobots(): string;
export declare function buildGuides(opts: { contentDir: string; outDir: string }): Guide[];

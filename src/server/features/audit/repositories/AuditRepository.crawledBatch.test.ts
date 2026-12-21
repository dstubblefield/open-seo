import { beforeEach, expect, it, vi } from "vitest";
import type { CrawledPageResult } from "@/server/lib/audit/types";
import type { AuditIssueType } from "@/shared/audit-issues";
import { AuditRepository } from "./AuditRepository";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
const testDb = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({
  DB_BATCH_SIZE: 100,
  runBatch: testDb.runBatch,
}));

function page(id: string, statusCode: number): CrawledPageResult {
  return {
    id,
    url: `https://example.com/${id}`,
    statusCode,
    fetchClass: "ok",
    redirectUrl: null,
    title: "",
    metaDescription: "",
    canonicalUrl: null,
    robotsMeta: null,
    xRobotsTag: null,
    headerCanonicalUrl: null,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    h1Count: 0,
    h2Count: 0,
    h3Count: 0,
    h4Count: 0,
    h5Count: 0,
    h6Count: 0,
    headingOrder: [],
    wordCount: 0,
    contentHash: null,
    isHtml: true,
    htmlBytes: 0,
    truncated: false,
    rateLimited: false,
    imagesTotal: 0,
    imagesMissingAlt: 0,
    images: [],
    imagesMissingDimensions: 0,
    links: [],
    hasStructuredData: false,
    invalidStructuredData: 0,
    hreflangTags: [],
    isIndexable: true,
    responseTimeMs: 100,
    crawlDepth: 1,
    inSitemap: false,
  };
}

function issue(pageId: string, issueType: AuditIssueType) {
  return { pageId, pageUrl: `https://example.com/${pageId}`, issueType };
}

beforeEach(async () => {
  await testDb.seedProject();
  await testDb.client.execute(
    "INSERT INTO audits (id, project_id, started_by_user_id, start_url) VALUES ('audit', 'project', 'user', 'https://example.com/')",
  );
});

it("replaces the issues of a page a retried step crawled again", async () => {
  // The first attempt saw a 503, then the step died before it finished.
  await AuditRepository.insertCrawledBatch(
    "audit",
    [page("about", 503), page("contact", 200)],
    [issue("about", "server-error"), issue("contact", "missing-title")],
  );
  // The retry crawls about again and it answers 200. contact is not in this
  // batch, so its issues stay.
  await AuditRepository.insertCrawledBatch(
    "audit",
    [page("about", 200)],
    [issue("about", "thin-content")],
  );

  const issues = await testDb.client.execute(
    "SELECT page_id, issue_type FROM audit_issues ORDER BY page_id",
  );
  expect(issues.rows.map((row) => [row.page_id, row.issue_type])).toEqual([
    ["about", "thin-content"],
    ["contact", "missing-title"],
  ]);
});

import { inArray } from "drizzle-orm";
import { chunk } from "remeda";
import { auditIssues, auditPages } from "@/db/schema";
import { type BatchExecutor, DB_BATCH_SIZE, runBatch } from "@/db/runBatch";
import type { DetectedIssue } from "@/server/lib/audit/issues/page-reporters";
import type { CrawledPageResult } from "@/server/lib/audit/types";
import { insertIssues } from "./auditIssueWrites";

/**
 * Persist one crawled sub-batch (pages + per-page issues). Called inside the
 * crawl-chunk Workflow step so results land in the app DB incrementally
 * instead of accumulating in memory until finalize. Link edges go to the
 * audit's scratchpad DO, not here.
 *
 * Idempotent on step retry: callers assign deterministic page ids
 * (deterministicAuditRowId) and issue ids are derived from stable content.
 * Page rows upsert (a retried fetch may legitimately differ — last attempt
 * wins), and the same batch drops the pages' earlier issues, so a page that
 * answered 503 and then 200 keeps no server-error.
 */
export async function insertCrawledBatch(
  auditId: string,
  pages: CrawledPageResult[],
  issues: DetectedIssue[],
) {
  for (const batch of chunk(pages, DB_BATCH_SIZE)) {
    await runBatch((tx) => [
      tx.delete(auditIssues).where(
        inArray(
          auditIssues.pageId,
          batch.map((page) => page.id),
        ),
      ),
      ...batch.map((page) => upsertCrawledPage(tx, auditId, page)),
    ]);
  }

  await insertIssues(auditId, issues);
}

function upsertCrawledPage(
  tx: BatchExecutor,
  auditId: string,
  page: CrawledPageResult,
) {
  const dataColumns = {
    url: page.url,
    statusCode: page.statusCode,
    redirectUrl: page.redirectUrl,
    title: page.title,
    metaDescription: page.metaDescription,
    canonicalUrl: page.canonicalUrl,
    robotsMeta: page.robotsMeta,
    xRobotsTag: page.xRobotsTag,
    headerCanonicalUrl: page.headerCanonicalUrl,
    ogTitle: page.ogTitle,
    ogDescription: page.ogDescription,
    ogImage: page.ogImage,
    h1Count: page.h1Count,
    h2Count: page.h2Count,
    h3Count: page.h3Count,
    h4Count: page.h4Count,
    h5Count: page.h5Count,
    h6Count: page.h6Count,
    wordCount: page.wordCount,
    contentHash: page.contentHash,
    imagesTotal: page.imagesTotal,
    imagesMissingAlt: page.imagesMissingAlt,
    internalLinkCount: page.links.filter((l) => l.isInternal).length,
    externalLinkCount: page.links.filter((l) => !l.isInternal).length,
    hasStructuredData: page.hasStructuredData,
    isIndexable: page.isIndexable,
    fetchClass: page.fetchClass,
    crawlDepth: page.crawlDepth,
    inSitemap: page.inSitemap,
    responseTimeMs: page.responseTimeMs,
  };
  return tx
    .insert(auditPages)
    .values({ id: page.id, auditId, ...dataColumns })
    .onConflictDoUpdate({ target: auditPages.id, set: dataColumns });
}

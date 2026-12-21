import { expect, it, vi } from "vitest";
import { RankTrackingRepository } from "./RankTrackingRepository";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
const testDb = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  const { drizzle } = await import("drizzle-orm/libsql");
  const sqlite = await createAiVisibilityTestDb();
  const db = drizzle(sqlite.client, {
    logger: {
      // Refuse what D1 refuses: more than 100 bound parameters in one statement.
      logQuery: (_query, params) => {
        if (params.length > 100)
          throw new Error(
            `D1 binds at most 100 parameters, got ${params.length}`,
          );
      },
    },
  });
  return { sqlite, db };
});
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ DB_BATCH_SIZE: 100 }));

it("lists more trackers than D1 can bind in one statement", async () => {
  await testDb.sqlite.seedProject();
  await testDb.sqlite.client.executeMultiple(`
    INSERT INTO rank_tracking_configs (id, project_id, domain, serp_depth)
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 101)
      SELECT 'cfg_' || i, 'project', 'site' || i || '.com', 20 FROM n;
    INSERT INTO rank_check_runs (id, config_id, project_id, status)
      VALUES ('run', 'cfg_1', 'project', 'running');
  `);

  const summaries = await RankTrackingRepository.getConfigSummaries("project");

  expect(summaries).toHaveLength(101);
  expect(summaries.filter((c) => c.checkRunning).map((c) => c.id)).toEqual([
    "cfg_1",
  ]);
});

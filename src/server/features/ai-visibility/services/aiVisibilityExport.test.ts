import { afterAll, expect, it, vi } from "vitest";
import { handleAiVisibilityDownload } from "./aiVisibilityExport";

const { NOT_PICKED, EXPORT_ID } = vi.hoisted(() => ({
  NOT_PICKED: "22222222-2222-4222-8222-222222222222",
  EXPORT_ID: "33333333-3333-4333-8333-333333333333",
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    // The export exists, so only the access check can refuse it.
    R2: {
      get: async () => ({
        body: "prompt,answer",
        customMetadata: {
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          format: "csv",
        },
      }),
    },
  },
}));
const fixture = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  const { drizzle } = await import("drizzle-orm/libsql");
  const schema = await import("@/db/schema");
  const { client } = await createAiVisibilityTestDb();
  return { client, db: drizzle(client, { schema }) };
});
vi.mock("@/db/d1/client", () => ({ d1Db: fixture.db }));
vi.mock("@/db/pg/client", () => ({ pgDb: null }));
vi.mock("@/middleware/ensure-user/resolve", () => ({
  resolveUserContextFromHeaders: async () => ({
    userId: "pat",
    userEmail: "pat@example.test",
    emailVerified: true,
    organizationId: "org-a",
    role: "member",
  }),
}));
afterAll(() => fixture.client.close());

it("refuses a member the export of a project not picked for them", async () => {
  await fixture.client.executeMultiple(`
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Agency', 'org-a', 0);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('pat', 'Pat', 'pat@example.test', 1, 0, 0);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('m-pat', 'org-a', 'pat', 'member', 0);
    INSERT INTO projects (id, organization_id, name) VALUES ('${NOT_PICKED}', 'org-a', 'Client B');
  `);

  const response = await handleAiVisibilityDownload(
    new Request(
      `https://seo.example.test/api/ai-visibility/download?projectId=${NOT_PICKED}&exportId=${EXPORT_ID}`,
    ),
  );

  expect(response.status).toBe(404);
});

import { afterAll, expect, it, vi } from "vitest";
import { getAuth } from "@/lib/auth";
import { resolveHostedContext } from "./hosted";

// Password mode: the self-host with its own accounts, where only the first
// visitor signs up without an invitation.
vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    KV: { get: async () => null, put: async () => undefined },
    AUTH_MODE: "password",
    BETTER_AUTH_URL: "https://seo.example.test",
    BETTER_AUTH_SECRET: crypto.randomUUID(),
  },
  waitUntil: () => undefined,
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
vi.mock("@/server/features/google/GoogleAccountService", () => ({
  GoogleAccountService: { disconnectMember: async () => undefined },
}));
vi.mock("@/server/lib/posthog", () => ({}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://seo.example.test"),
  setCookie: () => undefined,
}));

const auth = getAuth();
afterAll(() => fixture.client.close());

const password = crypto.randomUUID();

async function signIn(email: string) {
  const result = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  return new Headers({
    cookie: result.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  });
}

async function signUpAndIn(name: string) {
  const email = `${name}@example.test`;
  await auth.api.signUpEmail({ body: { name, email, password } });
  return signIn(email);
}

it("shuts a removed teammate out instead of giving them a workspace", async () => {
  const owner = await signUpAndIn("owner");
  const { organizationId } = await resolveHostedContext(owner);
  const invitation = await auth.api.createInvitation({
    headers: owner,
    body: { email: "mate@example.test", role: "admin", organizationId },
  });
  const mate = await signUpAndIn("mate");
  await auth.api.acceptInvitation({
    headers: mate,
    body: { invitationId: invitation.id },
  });
  await expect(resolveHostedContext(mate)).resolves.toMatchObject({
    organizationId,
  });

  await auth.api.removeMember({
    headers: owner,
    body: { memberIdOrEmail: "mate@example.test", organizationId },
  });

  // Their open session, and a fresh sign-in.
  await expect(resolveHostedContext(mate)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(signIn("mate@example.test")).rejects.toMatchObject({
    status: "FORBIDDEN",
  });
});

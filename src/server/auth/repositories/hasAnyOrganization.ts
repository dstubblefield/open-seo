import { db } from "@/db";

// Whether any organization exists yet: a fresh installation has none. Password
// mode founds an organization only then (default-hosted-organization.ts).
export async function hasAnyOrganization() {
  const first = await db.query.organization.findFirst({
    columns: { id: true },
  });
  return first !== undefined;
}

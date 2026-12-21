import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve("scripts/selfhost-deploy-preflight.mjs");

// Runs the preflight against `envFile`; the API token skips the login check.
function preflight(envFile: string) {
  const cwd = mkdtempSync(path.join(tmpdir(), "preflight-"));
  writeFileSync(path.join(cwd, ".env.selfhost"), envFile);
  return spawnSync(process.execPath, [script], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CLOUDFLARE_API_TOKEN: "test" },
  });
}

describe("deploy:selfhost preflight", () => {
  it("reads .env.selfhost as the deploy does", () => {
    const result = preflight(
      "export DATAFORSEO_API_KEY=abc\nAUTH_MODE=password # email accounts\n",
    );

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("treats a key whose value is only a comment as unset", () => {
    const result = preflight(
      "DATAFORSEO_API_KEY=   # paste your key here\nAUTH_MODE=password\n",
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Neither");
  });
});

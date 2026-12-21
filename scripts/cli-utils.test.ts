import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLocalEnv } from "./cli-utils";

const cwd = process.cwd();
afterEach(() => process.chdir(cwd));

describe("loadLocalEnv", () => {
  it("drops an inline comment from a value", () => {
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    const dir = mkdtempSync(path.join(tmpdir(), "cli-env-"));
    writeFileSync(
      path.join(dir, ".env.local"),
      "CLOUDFLARE_API_TOKEN=tok123          # needs D1 read\n",
    );
    process.chdir(dir);

    loadLocalEnv();

    expect(process.env.CLOUDFLARE_API_TOKEN).toBe("tok123");
  });
});

import { describe, expect, it } from "vitest";
import { defaultParseSearch } from "@tanstack/react-router";
import { z } from "zod";
import { Route } from "@/routes/_auth.sign-up";

describe("sign-up search", () => {
  it("keeps numeric UTM tags, which the router parses as numbers", () => {
    const schema = Route.options.validateSearch;
    if (!(schema instanceof z.ZodType)) throw new Error("not a Zod schema");

    expect(
      schema.parse(
        defaultParseSearch("?utm_campaign=21934567890&utm_content=7"),
      ),
    ).toMatchObject({ utm_campaign: "21934567890", utm_content: "7" });
  });
});

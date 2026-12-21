import { describe, expect, it } from "vitest";
import { defaultParseSearch } from "@tanstack/react-router";
import { Route } from "@/routes/_auth.sign-up";

describe("sign-up search", () => {
  it("keeps numeric UTM tags, which the router parses as numbers", () => {
    const validate = Route.options.validateSearch as {
      parse: (input: unknown) => Record<string, unknown>;
    };
    const search = validate.parse(
      defaultParseSearch("?utm_campaign=21934567890&utm_content=7"),
    );

    expect(search.utm_campaign).toBe("21934567890");
    expect(search.utm_content).toBe("7");
  });
});

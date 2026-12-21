import { describe, expect, it } from "vitest";
import { buildCsv } from "@/client/lib/csv";
import { parseKeywordList } from "./parseKeywordList";

describe("parseKeywordList", () => {
  it("re-imports OpenSEO's own CSV export", () => {
    const csv = buildCsv(
      ["Keyword", "Volume"],
      [
        ['65" tv', 5400],
        ["tv stand", 900],
      ],
    );

    expect(parseKeywordList(csv)).toEqual(['65" tv', "tv stand"]);
  });

  it("keeps a quoted first cell that holds a comma", () => {
    expect(
      parseKeywordList('Keyword,Volume\n"shoes, men",1000\nboots,500'),
    ).toEqual(["shoes, men", "boots"]);
  });
});

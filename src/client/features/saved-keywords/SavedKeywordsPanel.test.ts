import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { load } from "cheerio";
import { describe, expect, it, vi } from "vitest";
import { Currency } from "@/shared/currency";
import { SavedKeywordsPanel } from "./SavedKeywordsPanel";
import { EMPTY_SAVED_KEYWORDS_FILTERS } from "./savedKeywordsFilterTypes";

vi.mock("@/serverFunctions/currency", () => ({ getCurrency: vi.fn() }));

describe("SavedKeywordsPanel", () => {
  it("shows the last page when the URL's page is past the end", () => {
    // 120 keywords, 50 a page: deleting all of page 3 leaves 100.
    const client = new QueryClient();
    client.setQueryData(["currency"], { currency: Currency.Usd, perUsd: 1 });
    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SavedKeywordsPanel, {
          projectId: "p1",
          rows: [],
          shown: 100,
          total: 100,
          hasData: true,
          fetching: false,
          loadError: null,
          tags: [],
          selectedTagIds: [],
          onTagsChange: noop,
          onManageTags: noop,
          filters: EMPTY_SAVED_KEYWORDS_FILTERS,
          onFiltersChange: noop,
          onClearAll: noop,
          allRows: undefined,
          onNeedAllRows: noop,
          sort: undefined,
          onSort: noop,
          selected: new Set<string>(),
          onSelect: noop,
          page: 3,
          pageSize: 50,
          onPage: noop,
          onPageSize: noop,
          exporting: false,
          onExport: noop,
          onImport: noop,
        }),
      ),
    );

    expect(load(html)("footer .o-tnum").text()).toBe("51–100 of 100 keywords");
  });
});

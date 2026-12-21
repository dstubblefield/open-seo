import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverUrls, parseRobotsTxt } from "@/server/lib/audit/discovery";

// Resolves the request-signing env lookup instantly, so it can't race the
// fake timers below.
vi.mock("cloudflare:workers", () => ({ env: {} }));

function sitemapXml(urls: string[]): string {
  const entries = urls.map((url) => `<url><loc>${url}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset>${entries}</urlset>`;
}

function sitemapIndexXml(sitemaps: string[]): string {
  const entries = sitemaps
    .map((url) => `<sitemap><loc>${url}</loc></sitemap>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex>${entries}</sitemapindex>`;
}

describe("discoverUrls", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Shopify's edge refuses a crawler's first requests now and then; a sitemap
  // shard dropped on a 429 took every URL in it out of the audit.
  it("retries a sitemap refused with 429 after its Retry-After", async () => {
    vi.useFakeTimers();
    let sitemapFetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/robots.txt") || url.endsWith("/llms.txt")) {
          return Promise.resolve(new Response("User-agent: *\nAllow: /"));
        }
        sitemapFetches += 1;
        return Promise.resolve(
          sitemapFetches === 1
            ? new Response("local_rate_limited", {
                status: 429,
                headers: { "retry-after": "5" },
              })
            : new Response(sitemapXml(["https://example.com/a"]), {
                headers: { "content-type": "application/xml" },
              }),
        );
      }),
    );

    const discovery = discoverUrls("https://example.com", 10);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(sitemapFetches).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    const { urls } = await discovery;

    expect(urls).toEqual(["https://example.com/a"]);
  });

  // Only a clear 404 means "no llms.txt"; a block or server error says nothing.
  it.each([
    [404, true],
    [200, false],
    [403, false],
    [503, false],
  ])("reports llms.txt status %i as missing: %s", async (status, missing) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          new Response("", {
            status: url.endsWith("/llms.txt") ? status : 404,
          }),
        ),
      ),
    );

    const { llmsTxtMissing } = await discoverUrls("https://example.com", 10);

    expect(llmsTxtMissing).toBe(missing);
  });

  it("neither fetches nor reports llms.txt when robots.txt disallows it", async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith("/robots.txt")
          ? new Response("User-agent: *\nDisallow: /llms.txt")
          : new Response("", { status: 404 }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { llmsTxtMissing } = await discoverUrls("https://example.com", 10);

    expect(llmsTxtMissing).toBe(false);
    expect(fetchMock).not.toHaveBeenCalledWith(
      "https://example.com/llms.txt",
      expect.anything(),
    );
  });

  // The root llms.txt is outside a subfolder audit and behind an exclusion.
  it.each<[string, string | undefined, string[] | undefined]>([
    ["a subfolder audit", "/en", undefined],
    ["an excluded path", undefined, ["/llms.txt"]],
  ])(
    "neither fetches nor reports llms.txt for %s",
    async (_scope, pathPrefix, excludePaths) => {
      const fetchMock = vi.fn((_url: string) =>
        Promise.resolve(new Response("", { status: 404 })),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { llmsTxtMissing } = await discoverUrls(
        "https://example.com",
        10,
        null,
        pathPrefix,
        excludePaths,
      );

      expect(llmsTxtMissing).toBe(false);
      expect(fetchMock).not.toHaveBeenCalledWith(
        "https://example.com/llms.txt",
        expect.anything(),
      );
    },
  );

  // Seeding the frontier is what sets a page's in-sitemap flag, so a URL
  // dropped here reports inSitemap: false once the crawl reaches it through a
  // link. Real sitemaps bury the homepage in the middle of the list
  // (bannerbear.com lists it 387th of 1,328).
  it("returns sitemap URLs listed past the crawl's page budget", async () => {
    const posts = Array.from(
      { length: 5 },
      (_, index) => `https://example.com/blog/post-${index}/`,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("/robots.txt")
            ? new Response("User-agent: *\nAllow: /")
            : new Response(sitemapXml([...posts, "https://example.com/"]), {
                headers: { "content-type": "application/xml" },
              }),
        ),
      ),
    );

    const { urls } = await discoverUrls("https://example.com", 2);

    expect(urls).toContain("https://example.com/");
  });

  it("discovers a subfolder's own sitemap and skips sibling microsite sitemaps", async () => {
    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        fetchedUrls.push(url);
        if (url === "https://example.com/robots.txt") {
          return Promise.resolve(
            new Response(
              [
                "User-agent: *",
                "Sitemap: https://example.com/worthing/sitemap_index.xml",
                "Sitemap: https://example.com/lincoln-newark/sitemap_index.xml",
              ].join("\n"),
            ),
          );
        }
        if (url === "https://example.com/lincoln-newark/sitemap.xml") {
          return Promise.resolve(
            new Response(null, {
              status: 301,
              headers: {
                location:
                  "https://example.com/lincoln-newark/sitemap_index.xml",
              },
            }),
          );
        }
        if (url === "https://example.com/lincoln-newark/sitemap_index.xml") {
          return Promise.resolve(
            new Response(
              sitemapIndexXml([
                "https://example.com/lincoln-newark/page-sitemap.xml",
              ]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        if (url === "https://example.com/lincoln-newark/page-sitemap.xml") {
          return Promise.resolve(
            new Response(
              sitemapXml([
                "https://example.com/lincoln-newark/",
                "https://example.com/lincoln-newark/services/",
                "https://example.com/lincoln-newark-2/other/",
              ]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        if (url === "https://example.com/sitemap.xml") {
          return Promise.resolve(
            new Response(
              sitemapXml([
                "https://example.com/",
                "https://example.com/fareham-gosport/",
              ]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        return Promise.resolve(new Response("Not found", { status: 404 }));
      }),
    );

    const { urls } = await discoverUrls(
      "https://example.com",
      50,
      null,
      "/lincoln-newark",
    );

    expect(urls).toEqual([
      "https://example.com/lincoln-newark/",
      "https://example.com/lincoln-newark/services/",
    ]);
    expect(fetchedUrls).not.toContain(
      "https://example.com/worthing/sitemap_index.xml",
    );
  });

  it("filters shared root sitemaps before the discovery cap drops subfolder URLs", async () => {
    const otherLocale = Array.from(
      { length: 600 },
      (_, index) => `https://example.com/de/page-${index}/`,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/robots.txt")) {
          return Promise.resolve(new Response("User-agent: *\nAllow: /"));
        }
        if (url === "https://example.com/sitemap.xml") {
          return Promise.resolve(
            new Response(
              sitemapXml([
                ...otherLocale,
                "https://example.com/en/pricing",
                "https://example.com/en/about",
              ]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        return Promise.resolve(new Response("Not found", { status: 404 }));
      }),
    );

    const { urls } = await discoverUrls("https://example.com", 10, null, "/en");

    expect(urls).toEqual([
      "https://example.com/en/pricing",
      "https://example.com/en/about",
    ]);
  });

  it("still visits declared shared-directory sitemaps when the subfolder has no sitemap of its own", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/robots.txt")) {
          return Promise.resolve(
            new Response(
              "User-agent: *\nSitemap: https://example.com/sitemaps/blog.xml",
            ),
          );
        }
        if (url === "https://example.com/sitemap.xml") {
          return Promise.resolve(
            new Response(
              sitemapXml(["https://example.com/", "https://example.com/blog"]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        if (url === "https://example.com/sitemaps/blog.xml") {
          return Promise.resolve(
            new Response(
              sitemapXml([
                "https://example.com/blog/post-1",
                "https://example.com/blogging/not-a-match",
              ]),
              { headers: { "content-type": "application/xml" } },
            ),
          );
        }
        return Promise.resolve(new Response("Not found", { status: 404 }));
      }),
    );

    const { urls } = await discoverUrls(
      "https://example.com",
      50,
      null,
      "/blog",
    );

    expect(urls).toEqual([
      "https://example.com/blog",
      "https://example.com/blog/post-1",
    ]);
  });
});

describe("parseRobotsTxt", () => {
  it("applies an OpenSEO-Audit group over the wildcard group", () => {
    const robots = parseRobotsTxt(
      "https://example.com",
      "User-agent: *\nAllow: /\n\nUser-agent: OpenSEO-Audit\nDisallow: /private/",
    );

    expect(robots.isAllowed("https://example.com/private/page")).toBe(false);
    expect(robots.isAllowed("https://example.com/public")).toBe(true);
  });

  it("skips the audit's excluded paths, like Disallow rules", () => {
    const { isAllowed } = parseRobotsTxt("https://example.com", null, [
      "/blog/",
      "/*/print",
      "/*.pdf$",
      "/*?sort=",
      "/café/",
      "/d%c3%a9j%c3%a0/",
    ]);
    const allowed = (path: string) => isAllowed(`https://example.com${path}`);

    expect(allowed("/blog/post")).toBe(false);
    expect(allowed("/blog")).toBe(true);
    expect(allowed("/docs/blog/post")).toBe(true);
    expect(allowed("/docs/guide/print")).toBe(false);
    expect(allowed("/files/a.pdf")).toBe(false);
    expect(allowed("/files/a.pdf.html")).toBe(true);
    expect(allowed("/shop?sort=price")).toBe(false);
    // URL percent-encodes the path, so the pattern is compared encoded too.
    expect(allowed("/café/menu")).toBe(false);
    expect(allowed("/caf%C3%A9/menu")).toBe(false);
    expect(allowed("/caf%c3%a9/menu")).toBe(false);
    // ...and a pattern written with lower-case escapes matches too.
    expect(allowed("/déjà/vu")).toBe(false);
    // The crawl treats www and the bare domain as one site.
    expect(isAllowed("https://www.example.com/blog/post")).toBe(false);
  });

  it("restricts crawled URLs to the subfolder prefix on segment boundaries", () => {
    const { isAllowed } = parseRobotsTxt(
      "https://example.com",
      null,
      [],
      "/lincoln-newark",
    );

    expect(isAllowed("https://example.com/lincoln-newark")).toBe(true);
    expect(isAllowed("https://example.com/lincoln-newark/")).toBe(true);
    expect(isAllowed("https://www.example.com/lincoln-newark/services")).toBe(
      true,
    );
    expect(isAllowed("https://example.com/lincoln-newark-2/services")).toBe(
      false,
    );
    expect(isAllowed("https://example.com/")).toBe(false);
    expect(isAllowed("https://example.com/fareham-gosport/")).toBe(false);
  });
});

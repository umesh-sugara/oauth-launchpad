import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiGuideSchema, geminiModels, geminiSources, resolveUrlMeta, isGroundingRedirect, pickProvider } from "../lib/agent";

describe("resolveUrlMeta", () => {
  const R = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc";
  afterEach(() => vi.unstubAllGlobals());

  it("replaces grounding redirects with the page they point to and leaves other URLs alone", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://developers.notion.com/docs/authorization" } }));
    vi.stubGlobal("fetch", fetchMock);
    const out = await resolveUrlMeta({
      urlMetadata: [
        { retrievedUrl: R, urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
        { retrievedUrl: "https://example.com/a", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
      ],
    });
    expect(out?.urlMetadata?.map((m) => m.retrievedUrl)).toEqual(["https://developers.notion.com/docs/authorization", "https://example.com/a"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the redirect when it cannot be resolved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const out = await resolveUrlMeta({ urlMetadata: [{ retrievedUrl: R, urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" }] });
    expect(out?.urlMetadata?.[0].retrievedUrl).toBe(R);
  });

  it("passes through empty metadata", async () => {
    expect(await resolveUrlMeta(undefined)).toBeUndefined();
  });
});

describe("geminiModels", () => {
  it("tries GEMINI_MODEL first, then the stable fallback", () => {
    expect(geminiModels({ GEMINI_MODEL: " gemini-x " })).toEqual(["gemini-x", "gemini-flash-latest", "gemini-2.5-flash"]);
  });
  it("defaults to the latest-flash alias, then the stable fallback, without duplicates", () => {
    expect(geminiModels({})).toEqual(["gemini-flash-latest", "gemini-2.5-flash"]);
    expect(geminiModels({ GEMINI_MODEL: "gemini-2.5-flash" })).toEqual(["gemini-2.5-flash", "gemini-flash-latest"]);
  });
});

describe("geminiGuideSchema", () => {
  const text = JSON.stringify(geminiGuideSchema());
  it("has no $schema, $ref or $defs", () => {
    expect(text).not.toMatch(/"\$schema"|"\$ref"|"\$defs"/);
  });
  it("drops the safe-integer bounds zod adds to int()", () => {
    expect(text).not.toContain("9007199254740991");
  });
  it("still describes an object", () => {
    expect((geminiGuideSchema() as { type?: string }).type).toBe("object");
  });
});

describe("isGroundingRedirect", () => {
  it("accepts Google's grounding redirect host and path", () => {
    expect(isGroundingRedirect("https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC")).toBe(true);
  });
  it("rejects the marker smuggled into another host's URL", () => {
    expect(isGroundingRedirect("https://evil.example/?x=vertexaisearch.cloud.google.com/grounding-api-redirect")).toBe(false);
    expect(isGroundingRedirect("https://vertexaisearch.cloud.google.com.evil.example/grounding-api-redirect/x")).toBe(false);
  });
  it("rejects other paths and junk", () => {
    expect(isGroundingRedirect("https://vertexaisearch.cloud.google.com/other")).toBe(false);
    expect(isGroundingRedirect("not a url")).toBe(false);
  });
});

describe("pickProvider", () => {
  it("uses LLM_PROVIDER when it names a known provider", () => {
    expect(pickProvider({ LLM_PROVIDER: "gemini", ANTHROPIC_API_KEY: "a" })).toBe("gemini");
    expect(pickProvider({ LLM_PROVIDER: "Anthropic", GEMINI_API_KEY: "g" })).toBe("anthropic");
  });

  it("ignores an unknown LLM_PROVIDER and falls back to the keys", () => {
    expect(pickProvider({ LLM_PROVIDER: "openai", GEMINI_API_KEY: "g" })).toBe("gemini");
  });

  it("picks whichever key is set", () => {
    expect(pickProvider({ GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(pickProvider({ GOOGLE_API_KEY: "g" })).toBe("gemini");
    expect(pickProvider({ ANTHROPIC_API_KEY: "a" })).toBe("anthropic");
  });

  it("prefers Anthropic when both keys are set and no override", () => {
    expect(pickProvider({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" })).toBe("anthropic");
  });

  it("defaults to Anthropic with no keys (so the error names the missing key)", () => {
    expect(pickProvider({})).toBe("anthropic");
  });

  it("treats blank keys as unset", () => {
    expect(pickProvider({ ANTHROPIC_API_KEY: "  ", GEMINI_API_KEY: "g" })).toBe("gemini");
  });
});

describe("geminiSources", () => {
  it("keeps only pages the URL tool retrieved successfully, deduped, with stable ids", () => {
    const { sources, failed } = geminiSources([
      {
        urlMetadata: [
          { retrievedUrl: "https://developers.notion.com/docs/authorization", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
          { retrievedUrl: "https://example.com/blocked", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_ERROR" },
          { retrievedUrl: "https://developers.notion.com/docs/authorization", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
        ],
      },
      {
        urlMetadata: [
          { retrievedUrl: "https://www.notion.so/help/public-integrations", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
        ],
      },
    ]);
    expect(sources).toEqual([
      { id: 1, title: "developers.notion.com/docs/authorization", url: "https://developers.notion.com/docs/authorization" },
      { id: 2, title: "www.notion.so/help/public-integrations", url: "https://www.notion.so/help/public-integrations" },
    ]);
    expect(failed).toEqual(["https://example.com/blocked"]);
  });

  it("drops non-http(s) and malformed URLs", () => {
    const { sources } = geminiSources([
      {
        urlMetadata: [
          { retrievedUrl: "javascript:alert(1)", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
          { retrievedUrl: "not a url", urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
          { urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS" },
        ],
      },
    ]);
    expect(sources).toEqual([]);
  });

  it("handles missing metadata", () => {
    expect(geminiSources([undefined, {}])).toEqual({ sources: [], failed: [] });
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { encodeGuide, openSharedGuide } from "../lib/share";
import { Guide } from "../lib/schema";

const curated = Guide.parse(JSON.parse(readFileSync("data/guides/github.json", "utf8")));

describe("openSharedGuide", () => {
  it("round-trips a live guide", async () => {
    const live = { ...curated, kind: "live" as const };
    const out = await openSharedGuide(await encodeGuide(live));
    expect(out.app).toBe(curated.app);
    expect(out.sources.length).toBe(curated.sources.length);
  });

  it("treats every shared link as live: no 'curated' badge, no 'tested' claims", async () => {
    const forged = {
      ...curated,
      kind: "curated" as const,
      steps: curated.steps.map((s) => ({ ...s, evidence: "tested" as const })),
    };
    const out = await openSharedGuide(await encodeGuide(forged));
    expect(out.kind).toBe("live");
    expect(out.steps.some((s) => s.evidence === "tested")).toBe(false);
  });

  it("drops sources that are not http(s) links and their citations", async () => {
    const forged = { ...curated, sources: [...curated.sources, { id: 99, title: "x", url: "data:text/html,hi" }] };
    const out = await openSharedGuide(await encodeGuide(forged));
    expect(out.sources.find((s) => s.id === 99)).toBeUndefined();
  });

  it("rejects garbage", async () => {
    await expect(openSharedGuide("not-a-guide")).rejects.toThrow();
  });
});

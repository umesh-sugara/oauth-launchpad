import { describe, expect, it } from "vitest";
import { finalizeEvidence } from "../lib/validate";
import type { GuideBody, Source } from "../lib/schema";

const sources: Source[] = [
  { id: 1, title: "Docs", url: "https://docs.example.com/oauth" },
  { id: 2, title: "Review", url: "https://docs.example.com/review" },
];

function body(overrides: Partial<GuideBody> = {}): GuideBody {
  return {
    app: "Example",
    docs_url: "https://docs.example.com",
    verdict: {
      difficulty: "moderate",
      summary: "s",
      hands_on_time: "1h",
      approval_wait: "none",
      time_to_production: "1 day",
      evidence: "sourced",
      source_ids: [1],
    },
    works_before_approval: [],
    scenarios: [],
    steps: [],
    requirements: [],
    blockers: [],
    agent_can_do: [],
    you_must_do: [],
    uncertain: [],
    ...overrides,
  };
}

describe("finalizeEvidence", () => {
  it("removes citations to sources that were never retrieved", () => {
    const { guide, adjustments } = finalizeEvidence(
      body({ blockers: [{ blocker: "b", how_to_proceed: "p", source_ids: [2, 9] }] }),
      sources,
      "live",
    );
    expect(guide.blockers[0].source_ids).toEqual([2]);
    expect(adjustments.some((a) => a.includes("9"))).toBe(true);
  });

  it("downgrades a 'sourced' claim with no remaining source to 'inferred'", () => {
    const { guide } = finalizeEvidence(
      body({
        requirements: [{ item: "r", why_it_matters: "w", evidence: "sourced", source_ids: [7] }],
      }),
      sources,
      "live",
    );
    expect(guide.requirements[0]).toMatchObject({ evidence: "inferred", source_ids: [] });
  });

  it("never lets a live guide claim 'tested'", () => {
    const { guide } = finalizeEvidence(
      body({
        steps: [
          { title: "t", owner: "you", detail: "d", time: "5m", evidence: "tested", source_ids: [1] },
          { title: "u", owner: "you", detail: "d", time: "5m", evidence: "tested", source_ids: [] },
        ],
      }),
      sources,
      "live",
    );
    expect(guide.steps.map((s) => s.evidence)).toEqual(["inferred", "inferred"]);
  });

  it("keeps 'tested' on curated guides where a person did the step", () => {
    const { guide } = finalizeEvidence(
      body({
        steps: [{ title: "t", owner: "you", detail: "d", time: "5m", evidence: "tested", source_ids: [] }],
      }),
      sources,
      "curated",
    );
    expect(guide.steps[0].evidence).toBe("tested");
  });

  it("applies the same rules to the verdict", () => {
    const { guide } = finalizeEvidence(
      body({ verdict: { ...body().verdict, evidence: "sourced", source_ids: [5] } }),
      sources,
      "live",
    );
    expect(guide.verdict).toMatchObject({ evidence: "inferred", source_ids: [] });
  });
});

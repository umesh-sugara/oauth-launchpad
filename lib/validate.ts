import type { Evidence, GuideBody, Source } from "./schema";

/**
 * Deterministic evidence rules applied after the model writes a guide.
 * The model cannot cite a page that was never retrieved, cannot call a claim
 * "sourced" without a source, and a live guide cannot claim "tested",
 * because the live agent only reads docs; it performs no setup.
 */
export function finalizeEvidence(
  guide: GuideBody,
  sources: Source[],
  kind: "curated" | "live",
): { guide: GuideBody; adjustments: string[] } {
  const known = new Set(sources.map((s) => s.id));
  const adjustments: string[] = [];

  const cleanIds = (raw: number[], where: string): number[] => {
    const ids = [...new Set(raw)];
    const kept = ids.filter((id) => known.has(id));
    const dropped = ids.filter((id) => !known.has(id));
    if (dropped.length) adjustments.push(`${where}: removed citation(s) ${dropped.join(", ")} (not a retrieved source)`);
    return kept;
  };

  const cleanEvidence = (ev: Evidence, ids: number[], where: string): Evidence => {
    let next = ev;
    if (next === "tested" && kind === "live") next = "inferred";
    if (next === "sourced" && ids.length === 0) next = "inferred";
    if (next !== ev) adjustments.push(`${where}: "${ev}" downgraded to "${next}"`);
    return next;
  };

  const fix = <T extends { evidence: Evidence; source_ids: number[] }>(x: T, where: string): T => {
    const source_ids = cleanIds(x.source_ids, where);
    return { ...x, source_ids, evidence: cleanEvidence(x.evidence, source_ids, where) };
  };

  return {
    adjustments,
    guide: {
      ...guide,
      verdict: fix(guide.verdict, "verdict"),
      steps: guide.steps.map((s, i) => fix(s, `step ${i + 1}`)),
      requirements: guide.requirements.map((r, i) => fix(r, `requirement ${i + 1}`)),
      blockers: guide.blockers.map((b, i) => ({ ...b, source_ids: cleanIds(b.source_ids, `blocker ${i + 1}`) })),
    },
  };
}

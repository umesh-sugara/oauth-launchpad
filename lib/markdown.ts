import { AUDIENCE_LABEL, CAPABILITY_LABEL, type Guide } from "./schema";

const DIFF: Record<string, string> = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
// Guide text comes from a model reading web pages: escape what would break a table or a link.
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
const linkText = (s: string) => s.replace(/[[\]\\]/g, (c) => "\\" + c).replace(/\s+/g, " ");
const cite =(ids: number[]) => (ids.length ? " " + ids.map((i) => `[${i}]`).join("") : "");

export function guideToMarkdown(g: Guide): string {
  const L: string[] = [];
  L.push(`# ${g.app}: OAuth app setup and approval`, "");
  L.push(`Use case: ${g.use_case.capabilities.map((c) => CAPABILITY_LABEL[c]).join("; ")}. Who connects: ${AUDIENCE_LABEL[g.use_case.audience]}.`);
  L.push(`Checked ${g.checked_on}. ${g.review_note}`, "");
  L.push(`## Verdict: ${DIFF[g.verdict.difficulty]}`, "", g.verdict.summary + cite(g.verdict.source_ids), "");
  L.push(`- Hands-on time: ${g.verdict.hands_on_time}`, `- Approval wait: ${g.verdict.approval_wait}`, `- Time to production: ${g.verdict.time_to_production}`, "");
  L.push(`## Do you need your own OAuth app?`, "", g.composio.note, "");
  if (g.works_before_approval.length) L.push(`## What works before approval`, "", ...g.works_before_approval.map((w) => `- ${w}`), "");
  if (g.scenarios.length) {
    L.push(`## If your use case differs`, "", "| Scenario | Difficulty | Approval wait | What changes |", "|---|---|---|---|");
    for (const s of g.scenarios) L.push(`| ${cell(s.scenario)} | ${DIFF[s.difficulty]} | ${cell(s.approval_wait)} | ${cell(s.what_changes)} |`);
    L.push("");
  }
  L.push(`## Steps`, "");
  g.steps.forEach((s, i) => L.push(`${i + 1}. **${s.title}** (${s.owner === "you" ? "you" : s.owner === "agent" ? "agent can do" : "provider"}, ${s.time}, ${s.evidence}) ${s.detail}${cite(s.source_ids)}`));
  L.push("", `## Requirements and nuances`, "");
  for (const r of g.requirements) L.push(`- **${r.item}** (${r.evidence}): ${r.why_it_matters}${cite(r.source_ids)}`);
  L.push("", `## Blockers and how to proceed`, "");
  for (const b of g.blockers) L.push(`- **${b.blocker}**: ${b.how_to_proceed}${cite(b.source_ids)}`);
  L.push("", `## What an agent can do`, "", ...g.agent_can_do.map((a) => `- ${a}`));
  L.push("", `## Where you take over`, "", ...g.you_must_do.map((a) => `- ${a}`));
  L.push("", `## Not confirmed`, "", ...g.uncertain.map((u) => `- ${u}`));
  L.push("", `## Sources`, "", ...g.sources.map((s) => `${s.id}. [${linkText(s.title)}](<${s.url.replace(/[<>\s]/g, encodeURIComponent)}>)`), "");
  return L.join("\n");
}

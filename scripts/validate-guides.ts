import fs from "node:fs";
import path from "node:path";
import { Guide } from "../lib/schema";
import { finalizeEvidence } from "../lib/validate";

// Checks every curated guide: schema, citation integrity, and evidence counts.
const dir = path.join(process.cwd(), "data", "guides");
let failed = false;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  const parsed = Guide.safeParse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  if (!parsed.success) {
    failed = true;
    console.log(`FAIL ${f}\n${parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
    continue;
  }
  const g = parsed.data;
  const { adjustments } = finalizeEvidence(g, g.sources, "curated");
  const claims = [g.verdict, ...g.steps, ...g.requirements];
  const count = (e: string) => claims.filter((c) => c.evidence === e).length;
  console.log(
    `${adjustments.length ? "WARN" : "OK  "} ${f.padEnd(14)} ${g.verdict.difficulty.padEnd(9)} sources=${g.sources.length} ` +
      `sourced=${count("sourced")} inferred=${count("inferred")} uncertain=${count("uncertain")} tested=${count("tested")} open-questions=${g.uncertain.length}`,
  );
  for (const a of adjustments) console.log(`     ${a}`);
}
process.exit(failed ? 1 : 0);

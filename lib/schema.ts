import { z } from "zod";

/**
 * One guide format shared by the curated library and live generation.
 * Every claim that matters carries an evidence status and the ids of the
 * sources behind it, so a reader can tell what was checked from what was guessed.
 */

export const Difficulty = z.enum(["easy", "moderate", "hard", "very_hard"]);
export type Difficulty = z.infer<typeof Difficulty>;

/** tested = someone performed the step; sourced = a provider page says it;
 *  inferred = reasoned from sources but not stated; uncertain = not confirmed. */
export const Evidence = z.enum(["tested", "sourced", "inferred", "uncertain"]);
export type Evidence = z.infer<typeof Evidence>;

export const Owner = z.enum(["agent", "you", "provider"]);

export const Capability = z.enum(["sign_in", "read", "write", "admin"]);
export type Capability = z.infer<typeof Capability>;

export const Audience = z.enum(["just_me", "my_org", "public"]);
export type Audience = z.infer<typeof Audience>;

export const CAPABILITY_LABEL: Record<Capability, string> = {
  sign_in: "Sign users in / read their profile",
  read: "Read user data",
  write: "Write or send on the user's behalf",
  admin: "Org-wide or admin access",
};

export const AUDIENCE_LABEL: Record<Audience, string> = {
  just_me: "Just me / test accounts",
  my_org: "My own company or workspace",
  public: "Public customers (other companies)",
};

const SourceIds = z
  .array(z.number().int())
  .describe("ids from the sources list that support this claim");

export const GuideBody = z.object({
  app: z.string().describe("Provider/app name as developers know it"),
  docs_url: z.string().describe("Main developer docs URL for OAuth apps"),
  verdict: z.object({
    difficulty: Difficulty.describe("For the requested use case and audience"),
    summary: z.string().describe("2-3 sentences: why it is this hard, what the main gate is"),
    hands_on_time: z.string().describe("Developer's own effort, e.g. '30-60 min'"),
    approval_wait: z.string().describe("Wait for provider review, or 'none'"),
    time_to_production: z.string().describe("Realistic calendar time until real users can connect"),
    evidence: Evidence,
    source_ids: SourceIds,
  }),
  works_before_approval: z
    .array(z.string())
    .describe("What works before any review: test-user caps, unverified warnings, token expiry"),
  scenarios: z
    .array(
      z.object({
        scenario: z.string().describe("e.g. 'Only your own workspace' or 'Read-only scopes'"),
        difficulty: Difficulty,
        approval_wait: z.string(),
        what_changes: z.string(),
      }),
    )
    .describe("How difficulty shifts with other use cases or audiences"),
  steps: z.array(
    z.object({
      title: z.string(),
      owner: Owner.describe("agent = an AI agent can do or draft it; you = needs the developer (login, legal, payment, identity); provider = waiting on the provider"),
      detail: z.string(),
      time: z.string(),
      evidence: Evidence,
      source_ids: SourceIds,
    }),
  ),
  requirements: z
    .array(
      z.object({
        item: z.string(),
        why_it_matters: z.string(),
        evidence: Evidence,
        source_ids: SourceIds,
      }),
    )
    .describe("Requirements and nuances that could affect setup or approval"),
  blockers: z.array(
    z.object({
      blocker: z.string(),
      how_to_proceed: z.string(),
      source_ids: SourceIds,
    }),
  ),
  agent_can_do: z.array(z.string()),
  you_must_do: z.array(z.string()),
  uncertain: z.array(z.string()).describe("What could not be confirmed from the sources read"),
});
export type GuideBody = z.infer<typeof GuideBody>;

export const Source = z.object({
  id: z.number().int(),
  title: z.string(),
  url: z.string(),
});
export type Source = z.infer<typeof Source>;

export const ComposioStatus = z.object({
  managed: z.enum(["yes", "no", "unknown"]),
  toolkit: z.string().nullable(),
  note: z.string(),
});
export type ComposioStatus = z.infer<typeof ComposioStatus>;

export const Guide = GuideBody.extend({
  slug: z.string(),
  kind: z.enum(["curated", "live"]),
  checked_on: z.string().describe("ISO date the sources were read"),
  use_case: z.object({
    capabilities: z.array(Capability),
    audience: Audience,
  }),
  composio: ComposioStatus,
  sources: z.array(Source),
  review_note: z.string().describe("How this guide was checked, and by whom"),
});
export type Guide = z.infer<typeof Guide>;

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { fetchManagedList, lookupComposio } from "./composio";
import {
  AUDIENCE_LABEL,
  CAPABILITY_LABEL,
  type Audience,
  type Capability,
  type Guide,
  GuideBody,
  type Source,
  slugify,
} from "./schema";
import { finalizeEvidence } from "./validate";

export const MODEL = "claude-opus-5-5";

export type AgentEvent =
  | { type: "status"; message: string }
  | { type: "composio"; managed: string; note: string }
  | { type: "search"; query: string }
  | { type: "search_result"; count: number; error?: string }
  | { type: "fetch"; url: string }
  | { type: "fetch_result"; url: string; ok: boolean; title?: string; error?: string }
  | { type: "adjustments"; items: string[] }
  | { type: "guide"; guide: Guide }
  | { type: "error"; message: string };

export interface GenerateInput {
  app: string;
  capabilities: Capability[];
  audience: Audience;
}

const RESEARCH_SYSTEM = `You investigate what it takes for a developer to register an OAuth app with a provider and get it approved so the developer's own users can connect their accounts (for example, to an AI agent).

How to research:
- Identify the provider's own developer documentation domain first. Prefer official docs, policy pages, app review / verification pages, and the provider's help center. Ignore third-party blogs and integration-platform pages unless the provider has no public docs, and say so if you rely on them.
- Beware sibling products on the same domain (e.g. a provider's e-signature or hardware product) and legacy/deprecated pages. Confirm the page is about the right product and current API.
- Search before you fetch (web_fetch can only open URLs that already appeared in the conversation). Fetch every page you will rely on.
- Cover, for the developer's use case: where to register the app; redirect URI rules; scopes needed and whether any are sensitive/restricted/gated; whether review, verification, partner programs, security assessments, business verification or paid tiers apply; what works before approval (test users, caps, unverified warnings, token expiry); published review timelines; distribution limits (install caps, admin approval in customer orgs); token lifetimes/refresh.
- When a requirement would usually live on a page you have not found (e.g. marketplace or app-review requirements), run a follow-up search for it instead of assuming it does not exist.
- If a docs site renders with JavaScript and fetch returns little, try its help center, changelog, or GitHub docs instead.

Then write concise research notes: for each fact, the URL it came from and a short quote. Mark facts you could not find as "NOT FOUND". Never guess wait times or costs.`;

const COMPOSE_SYSTEM = `You turn research notes into a setup guide for a developer. Be concrete and brief. Lead with the decision: how hard, how long, what gates exist for THIS developer's use case and audience.

Evidence rules (strict):
- source_ids may only use ids from the numbered SOURCES list.
- evidence "sourced" only when a listed source states the claim. "inferred" when you reasoned it from sources. "uncertain" when not confirmed. Never use "tested".
- If the notes do not give a review timeline, write "No published timeline" rather than a number.
- Put everything the notes marked NOT FOUND or could not confirm into "uncertain".

Ownership: "agent" = an AI agent can do or draft it (pick minimal scopes, write a manifest or config, draft privacy-policy text and scope justifications, pre-fill forms, check redirect URIs). "you" = needs the human (sign in, create accounts, accept legal terms, verify identity or domain, pay, record a demo, press submit). "provider" = waiting on the provider.

Scenarios: 3-4 entries showing how difficulty changes for other use cases or audiences than the one requested (e.g. only your own workspace, fewer scopes, public listing).`;

function useCaseText(input: GenerateInput): string {
  const caps = input.capabilities.map((c) => CAPABILITY_LABEL[c]).join("; ");
  return `App: ${input.app}\nWhat the developer's agent needs to do: ${caps}\nWho will connect: ${AUDIENCE_LABEL[input.audience]}`;
}

/**
 * Two-stage pipeline:
 *  1. research: Claude with server-side web_search + web_fetch reads the provider's docs.
 *  2. compose: a structured-output call turns notes into the Guide schema.
 * Sources come from the pages actually fetched (assigned by code, not by the model),
 * then deterministic evidence rules are applied.
 */
export async function generateGuide(
  input: GenerateInput,
  emit: (e: AgentEvent) => void,
  client = new Anthropic(),
  signal?: AbortSignal,
): Promise<Guide> {
  emit({ type: "status", message: "Checking Composio's managed OAuth app list" });
  const list = await fetchManagedList();
  const composio = list
    ? lookupComposio(list, input.app)
    : { managed: "unknown" as const, toolkit: null, note: "Composio's managed-auth list could not be reached." };
  emit({ type: "composio", managed: composio.managed, note: composio.note });

  emit({ type: "status", message: "Researching the provider's developer docs" });
  const sources: Source[] = [];
  const seen = new Map<string, number>();
  const pendingFetch = new Map<string, string>(); // tool_use id -> url

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: `${useCaseText(input)}\n\nInvestigate what it takes to register and get approved an OAuth app for this use case, then write your research notes.`,
    },
  ];

  // Caps hold for the whole run, not per request: each pause_turn continuation
  // only gets what is left of the budget.
  const SEARCH_CAP = 6;
  const FETCH_CAP = 8;
  let searches = 0;
  let fetches = 0;
  let notes = "";
  let finished = false;
  for (let turn = 0; turn < 5; turn++) {
    if (turn > 0 && searches >= SEARCH_CAP && fetches >= FETCH_CAP) break;
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: RESEARCH_SYSTEM,
      tools: [
        { type: "web_search_20260209", name: "web_search", max_uses: Math.max(1, SEARCH_CAP - searches) },
        {
          type: "web_fetch_20260209",
          name: "web_fetch",
          max_uses: Math.max(1, FETCH_CAP - fetches),
          max_content_tokens: 12000,
        },
      ],
      messages,
    }, { signal });

    stream.on("contentBlock", (block) => {
      if (block.type === "server_tool_use") {
        const inp = block.input as { query?: string; url?: string };
        if (block.name === "web_search") searches++;
        if (block.name === "web_fetch") fetches++;
        if (block.name === "web_search" && inp.query) emit({ type: "search", query: inp.query });
        if (block.name === "web_fetch" && inp.url) {
          pendingFetch.set(block.id, inp.url);
          emit({ type: "fetch", url: inp.url });
        }
      } else if (block.type === "web_search_tool_result") {
        const c = block.content;
        if (Array.isArray(c)) emit({ type: "search_result", count: c.length });
        else emit({ type: "search_result", count: 0, error: c.error_code });
      } else if (block.type === "web_fetch_tool_result") {
        const c = block.content;
        const requested = pendingFetch.get(block.tool_use_id) ?? "";
        if (c.type === "web_fetch_result") {
          const title = (c.content.title ?? c.url).replace(/\s+/g, " ").slice(0, 200);
          if (!seen.has(c.url)) {
            const id = sources.length + 1;
            seen.set(c.url, id);
            sources.push({ id, title, url: c.url });
          }
          emit({ type: "fetch_result", url: c.url, ok: true, title });
        } else {
          emit({ type: "fetch_result", url: requested, ok: false, error: c.error_code });
        }
      }
    });

    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new Error("The model declined this research request.");
    notes += message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    if (message.stop_reason !== "pause_turn") {
      finished = true;
      break;
    }
    messages.push({ role: "assistant", content: message.content });
  }
  if (!finished) emit({ type: "status", message: "Research budget used up; writing the guide from the notes so far" });

  if (!notes.trim()) throw new Error("Research produced no notes.");

  emit({ type: "status", message: `Writing the guide from ${sources.length} pages read` });
  const sourceList = sources.length
    ? sources.map((s) => `[${s.id}] ${s.title} — ${s.url}`).join("\n")
    : "(no pages could be fetched)";

  const composed = await client.messages.parse({
    model: MODEL,
    max_tokens: 32000,
    output_config: { effort: "medium", format: zodOutputFormat(GuideBody) },
    system: COMPOSE_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${useCaseText(input)}\n\nComposio check (fact, do not contradict): ${composio.note}\n\nSOURCES:\n${sourceList}\n\nRESEARCH NOTES:\n${notes}`,
      },
    ],
  }, { signal });
  if (composed.stop_reason === "refusal") throw new Error("The model declined to write this guide.");
  if (composed.stop_reason === "max_tokens") throw new Error("The guide was too long to finish; try a narrower use case.");
  const body = composed.parsed_output;
  if (!body) throw new Error("The guide did not match the expected format.");

  const { guide: checked, adjustments } = finalizeEvidence(body, sources, "live");
  if (adjustments.length) emit({ type: "adjustments", items: adjustments });

  const guide: Guide = {
    ...checked,
    slug: slugify(input.app),
    kind: "live",
    checked_on: new Date().toISOString().slice(0, 10),
    use_case: { capabilities: input.capabilities, audience: input.audience },
    composio,
    sources,
    review_note:
      "Generated live by an AI agent that searched and read the sources listed. Not reviewed by a person and not hands-on tested: check the source behind any claim you will act on.",
  };
  emit({ type: "guide", guide });
  return guide;
}

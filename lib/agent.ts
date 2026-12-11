import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { GoogleGenAI, type Tool as GeminiTool } from "@google/genai";
import { z } from "zod";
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
/**
 * Gemini models to try in order: GEMINI_MODEL if set, then the "-latest" alias (keeps a deploy
 * current as Google rotates versions), then a pinned stable model in case an alias is retired.
 * A model that returns 404 is skipped.
 */
export function geminiModels(env: Env = process.env): string[] {
  const chain = [env.GEMINI_MODEL?.trim(), "gemini-flash-latest", "gemini-2.5-flash"].filter((m): m is string => !!m);
  return [...new Set(chain)];
}
/** Beta API: URL context, Google Search grounding and the "-latest" aliases live there. */
const GEMINI_API_VERSION = "v1beta";

export type Provider = "anthropic" | "gemini";
type Env = Record<string, string | undefined>;
const isSet = (v?: string) => !!v && v.trim().length > 0;

/**
 * Which model provider runs live generation, decided per request from the environment:
 * LLM_PROVIDER (anthropic | gemini) wins; otherwise whichever key is set, Anthropic first.
 * With no key at all it stays on Anthropic, whose client then reports the missing key.
 */
export function pickProvider(env: Env = process.env): Provider {
  const forced = env.LLM_PROVIDER?.trim().toLowerCase();
  if (forced === "anthropic" || forced === "gemini") return forced;
  if (isSet(env.ANTHROPIC_API_KEY)) return "anthropic";
  if (isSet(env.GEMINI_API_KEY) || isSet(env.GOOGLE_API_KEY)) return "gemini";
  return "anthropic";
}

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

const researchSystem = (toolRule: string) => `You investigate what it takes for a developer to register an OAuth app with a provider and get it approved so the developer's own users can connect their accounts (for example, to an AI agent).

How to research:
- Identify the provider's own developer documentation domain first. Prefer official docs, policy pages, app review / verification pages, and the provider's help center. Ignore third-party blogs and integration-platform pages unless the provider has no public docs, and say so if you rely on them.
- Beware sibling products on the same domain (e.g. a provider's e-signature or hardware product) and legacy/deprecated pages. Confirm the page is about the right product and current API.
- ${toolRule}
- Cover, for the developer's use case: where to register the app; redirect URI rules; scopes needed and whether any are sensitive/restricted/gated; whether review, verification, partner programs, security assessments, business verification or paid tiers apply; what works before approval (test users, caps, unverified warnings, token expiry); published review timelines; distribution limits (install caps, admin approval in customer orgs); token lifetimes/refresh.
- When a requirement would usually live on a page you have not found (e.g. marketplace or app-review requirements), run a follow-up search for it instead of assuming it does not exist.
- If a docs site renders with JavaScript and reading it returns little, try its help center, changelog, or GitHub docs instead.

Then write concise research notes: for each fact, the URL it came from and a short quote. Mark facts you could not find as "NOT FOUND". Never guess wait times or costs.`;

const RESEARCH_SYSTEM = researchSystem(
  "Search before you fetch (web_fetch can only open URLs that already appeared in the conversation). Fetch every page you will rely on.",
);
const RESEARCH_SYSTEM_GEMINI = researchSystem(
  "Search first, then read every page you will rely on with the URL context tool, using its full official URL. Only cite pages you actually read.",
);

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

interface Research {
  notes: string;
  sources: Source[];
  finished: boolean;
}

/**
 * Two-stage pipeline, on whichever provider pickProvider() selects:
 *  1. research: the model searches and reads the provider's docs
 *     (Claude: server-side web_search + web_fetch; Gemini: Google Search + URL context).
 *  2. compose: a structured-output call turns notes into the Guide schema.
 * Sources come from the pages actually read (assigned by code, not by the model),
 * then deterministic evidence rules are applied.
 */
export async function generateGuide(
  input: GenerateInput,
  emit: (e: AgentEvent) => void,
  client?: Anthropic,
  signal?: AbortSignal,
): Promise<Guide> {
  const provider: Provider = client ? "anthropic" : pickProvider();

  emit({ type: "status", message: "Checking Composio's managed OAuth app list" });
  const list = await fetchManagedList();
  const composio = list
    ? lookupComposio(list, input.app)
    : { managed: "unknown" as const, toolkit: null, note: "Composio's managed-auth list could not be reached." };
  emit({ type: "composio", managed: composio.managed, note: composio.note });

  emit({ type: "status", message: "Researching the provider's developer docs" });
  let research: Research;
  let body: GuideBody;
  let modelLabel: string;
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set.");
    const ai = new GoogleGenAI({ apiKey, apiVersion: GEMINI_API_VERSION });
    const gem: GeminiCtx = { ai, models: geminiModels(), used: new Set() };
    research = await researchGemini(input, emit, gem, signal);
    body = await composeWith(research, input, composio.note, emit, (prompt) => composeGemini(gem, prompt, signal));
    modelLabel = `Gemini (${[...gem.used].join(", ")})`;
  } else {
    const anthropic = client ?? new Anthropic();
    modelLabel = `Claude (${MODEL})`;
    research = await researchAnthropic(input, emit, anthropic, signal);
    body = await composeWith(research, input, composio.note, emit, (prompt) => composeAnthropic(anthropic, prompt, signal));
  }

  const { guide: checked, adjustments } = finalizeEvidence(body, research.sources, "live");
  if (adjustments.length) emit({ type: "adjustments", items: adjustments });

  const guide: Guide = {
    ...checked,
    slug: slugify(input.app),
    kind: "live",
    checked_on: new Date().toISOString().slice(0, 10),
    use_case: { capabilities: input.capabilities, audience: input.audience },
    composio,
    sources: research.sources,
    review_note: `Generated live by an AI agent (${modelLabel}) that searched and read the sources listed. Not reviewed by a person and not hands-on tested: check the source behind any claim you will act on.`,
  };
  emit({ type: "guide", guide });
  return guide;
}

async function composeWith(
  research: Research,
  input: GenerateInput,
  composioNote: string,
  emit: (e: AgentEvent) => void,
  compose: (prompt: string) => Promise<GuideBody>,
): Promise<GuideBody> {
  if (!research.finished) emit({ type: "status", message: "Research budget used up; writing the guide from the notes so far" });
  if (!research.notes.trim()) throw new Error("Research produced no notes.");

  emit({ type: "status", message: `Writing the guide from ${research.sources.length} pages read` });
  const sourceList = research.sources.length
    ? research.sources.map((s) => `[${s.id}] ${s.title} — ${s.url}`).join("\n")
    : "(no pages could be fetched)";
  return compose(
    `${useCaseText(input)}\n\nComposio check (fact, do not contradict): ${composioNote}\n\nSOURCES:\n${sourceList}\n\nRESEARCH NOTES:\n${research.notes}`,
  );
}

// ---------------------------------------------------------------- Anthropic

async function researchAnthropic(
  input: GenerateInput,
  emit: (e: AgentEvent) => void,
  client: Anthropic,
  signal?: AbortSignal,
): Promise<Research> {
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
  return { notes, sources, finished };
}

async function composeAnthropic(client: Anthropic, prompt: string, signal?: AbortSignal): Promise<GuideBody> {
  const composed = await client.messages.parse({
    model: MODEL,
    max_tokens: 32000,
    output_config: { effort: "medium", format: zodOutputFormat(GuideBody) },
    system: COMPOSE_SYSTEM,
    messages: [{ role: "user", content: prompt }],
  }, { signal });
  if (composed.stop_reason === "refusal") throw new Error("The model declined to write this guide.");
  if (composed.stop_reason === "max_tokens") throw new Error("The guide was too long to finish; try a narrower use case.");
  const body = composed.parsed_output;
  if (!body) throw new Error("The guide did not match the expected format.");
  return body;
}

// ---------------------------------------------------------------- Gemini

type UrlContextMeta = { urlMetadata?: { retrievedUrl?: string; urlRetrievalStatus?: string }[] } | undefined;

function httpUrl(raw?: string): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/**
 * Gemini's equivalent of "pages actually fetched": only URLs its URL-context tool
 * retrieved successfully become sources (ids assigned here, in order, deduped).
 * Search-result snippets alone never become sources.
 */
export function geminiSources(metas: UrlContextMeta[]): { sources: Source[]; failed: string[] } {
  const sources: Source[] = [];
  const failed: string[] = [];
  for (const meta of metas) {
    for (const m of meta?.urlMetadata ?? []) {
      const u = httpUrl(m.retrievedUrl);
      if (!u) continue;
      const url = m.retrievedUrl!;
      if (!(m.urlRetrievalStatus ?? "").includes("SUCCESS")) {
        if (!failed.includes(url)) failed.push(url);
        continue;
      }
      if (sources.some((s) => s.url === url)) continue;
      sources.push({ id: sources.length + 1, title: (u.host + u.pathname).replace(/\/$/, ""), url });
    }
  }
  return { sources, failed };
}

/** True only for Google's own grounding redirect endpoint (exact host, path prefix). */
export function isGroundingRedirect(uri: string): boolean {
  const u = httpUrl(uri);
  return !!u && u.protocol === "https:" && u.host === "vertexaisearch.cloud.google.com" && u.pathname.startsWith("/grounding-api-redirect/");
}

/** Google Search grounding returns redirect links; follow one hop to get the real page URL. */
async function resolveGroundingUrl(uri: string, signal?: AbortSignal): Promise<string | null> {
  if (!httpUrl(uri)) return null;
  if (!isGroundingRedirect(uri)) return uri;
  try {
    const timeout = AbortSignal.timeout(5000);
    const r = await fetch(uri, {
      method: "HEAD",
      redirect: "manual",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const loc = r.headers.get("location");
    return loc && httpUrl(loc) ? loc : null;
  } catch {
    return null;
  }
}

/**
 * URL context reports the link it opened; when the model opened a search result that link is
 * Google's grounding redirect. Swap each for the page it points to so sources show real URLs.
 * An unresolvable redirect is kept as is.
 */
export async function resolveUrlMeta(meta: UrlContextMeta, signal?: AbortSignal): Promise<UrlContextMeta> {
  if (!meta?.urlMetadata) return meta;
  const urlMetadata = await Promise.all(
    meta.urlMetadata.map(async (m) => {
      if (!m.retrievedUrl || !isGroundingRedirect(m.retrievedUrl)) return m;
      const real = await resolveGroundingUrl(m.retrievedUrl, signal);
      return real ? { ...m, retrievedUrl: real } : m;
    }),
  );
  return { ...meta, urlMetadata };
}

const GEMINI_READ_CAP = 8;

interface GeminiCtx {
  ai: GoogleGenAI;
  /** Remaining models to try; a 404 drops the head for the rest of the run. */
  models: string[];
  used: Set<string>;
}

type GeminiParams = Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">;

async function geminiGenerate(gem: GeminiCtx, params: GeminiParams) {
  for (;;) {
    const model = gem.models[0];
    if (!model) throw new Error("No configured Gemini model is available to this API key.");
    try {
      const r = await gem.ai.models.generateContent({ ...params, model });
      gem.used.add(model);
      return r;
    } catch (e) {
      if ((e as { status?: number }).status === 404 && gem.models.length > 1) {
        gem.models.shift();
        continue;
      }
      throw e;
    }
  }
}

async function researchGemini(
  input: GenerateInput,
  emit: (e: AgentEvent) => void,
  gem: GeminiCtx,
  signal?: AbortSignal,
): Promise<Research> {
  const metas: UrlContextMeta[] = [];
  const announced = new Set<string>();

  const run = async (prompt: string, tools: GeminiTool[]) => {
    const r = await geminiGenerate(gem, {
      contents: prompt,
      config: { systemInstruction: RESEARCH_SYSTEM_GEMINI, tools, abortSignal: signal },
    });
    const cand = r.candidates?.[0];
    if (cand?.finishReason === "SAFETY" || r.promptFeedback?.blockReason) {
      throw new Error("The model declined this research request.");
    }
    const g = cand?.groundingMetadata;
    for (const q of g?.webSearchQueries ?? []) emit({ type: "search", query: q });
    if (g?.webSearchQueries?.length) emit({ type: "search_result", count: g.groundingChunks?.length ?? 0 });
    const meta = await resolveUrlMeta(cand?.urlContextMetadata as UrlContextMeta, signal);
    metas.push(meta);
    for (const m of meta?.urlMetadata ?? []) {
      const url = m.retrievedUrl;
      if (!url || announced.has(url) || !httpUrl(url)) continue;
      announced.add(url);
      emit({ type: "fetch", url });
      const ok = (m.urlRetrievalStatus ?? "").includes("SUCCESS");
      emit({ type: "fetch_result", url, ok, ...(ok ? { title: url } : { error: m.urlRetrievalStatus }) });
    }
    return { text: r.text ?? "", chunks: g?.groundingChunks ?? [], finish: cand?.finishReason };
  };

  // Pass 1: search and read in one call.
  const first = await run(
    `${useCaseText(input)}\n\nInvestigate what it takes to register and get approved an OAuth app for this use case. Search for the provider's official docs, read the relevant pages, then write your research notes.`,
    [{ googleSearch: {} }, { urlContext: {} }],
  );

  // Pass 2: read the official pages search pointed at but pass 1 did not open,
  // so the notes rest on pages actually read rather than search snippets.
  const read = new Set(geminiSources(metas).sources.map((s) => s.url));
  const resolved = await Promise.all(
    first.chunks.slice(0, 2 * GEMINI_READ_CAP).map((c) => (c.web?.uri ? resolveGroundingUrl(c.web.uri, signal) : null)),
  );
  const candidates: string[] = [];
  for (const url of resolved) {
    if (candidates.length >= GEMINI_READ_CAP) break;
    if (url && !read.has(url) && !candidates.includes(url)) candidates.push(url);
  }
  let notes = first.text;
  let finish = first.finish;
  if (candidates.length) {
    emit({ type: "status", message: `Reading ${candidates.length} pages found by search` });
    const second = await run(
      `${useCaseText(input)}\n\nYour research notes so far:\n${first.text}\n\nRead these pages with the URL context tool and return the complete, corrected research notes (each fact with the URL it came from and a short quote; NOT FOUND where a page does not say):\n${candidates.join("\n")}`,
      [{ urlContext: {} }],
    );
    // A truncated second pass must not replace complete first-pass notes.
    if (second.text.trim() && (second.finish === "STOP" || first.finish !== "STOP")) {
      notes = second.text;
      finish = second.finish;
    }
  }

  return { notes, sources: geminiSources(metas).sources, finished: finish === "STOP" };
}

/** Drop keys Gemini does not need: $schema, and the ±2^53 bounds zod puts on every int(). */
function stripForGemini(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripForGemini);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  const isInt = (node as Record<string, unknown>).type === "integer";
  for (const [k, v] of Object.entries(node)) {
    if (k === "$schema") continue;
    if (isInt && (k === "minimum" || k === "maximum") && Math.abs(v as number) >= Number.MAX_SAFE_INTEGER) continue;
    out[k] = stripForGemini(v);
  }
  return out;
}

let guideJsonSchema: object | undefined;
/** JSON schema for Gemini's structured output, generated from the same zod type (re-validated after). */
export function geminiGuideSchema(): object {
  guideJsonSchema ??= stripForGemini(z.toJSONSchema(GuideBody)) as object;
  return guideJsonSchema;
}

async function composeGemini(gem: GeminiCtx, prompt: string, signal?: AbortSignal): Promise<GuideBody> {
  const r = await geminiGenerate(gem, {
    contents: prompt,
    config: {
      systemInstruction: COMPOSE_SYSTEM,
      responseMimeType: "application/json",
      responseJsonSchema: geminiGuideSchema(),
      maxOutputTokens: 32000,
      abortSignal: signal,
    },
  });
  const finish = r.candidates?.[0]?.finishReason;
  if (finish === "SAFETY" || r.promptFeedback?.blockReason) throw new Error("The model declined to write this guide.");
  if (finish === "MAX_TOKENS") throw new Error("The guide was too long to finish; try a narrower use case.");
  let raw: unknown;
  try {
    raw = JSON.parse(r.text ?? "");
  } catch {
    throw new Error("The guide did not match the expected format.");
  }
  const parsed = GuideBody.safeParse(raw);
  if (!parsed.success) throw new Error("The guide did not match the expected format.");
  return parsed.data;
}

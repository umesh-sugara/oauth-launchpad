# OAuth Launchpad

**Live:** https://oauth-launchpad-chi.vercel.app

Find out what it takes to register an OAuth app with a provider and get it approved, **for what your agent actually needs to do**.

Approval difficulty depends on the use case. Gmail send-only is a short review; reading inboxes for the public needs an annual paid security assessment. Slack is easy for your own workspace but very different for a public Marketplace listing. So the input is not just an app name. It is **app × capabilities** (sign in, read, write, admin) **× audience** (just me, my organization, the public). Before any research, the guide checks whether Composio already has a managed OAuth app for that toolkit. If it does, you may not need your own app yet.

## What's here

- **Library**: five checked guides covering a range of difficulty:
  - GitHub (easy)
  - HubSpot (moderate)
  - Slack (hard)
  - Gmail (very hard)
  - LinkedIn (very hard, Company Page posting)
- **Live generation**: type any app name or URL. An agent searches and reads the provider's own docs, and the page shows each search and page read as it happens. It then writes a guide in a fixed format. Expect a few minutes per run (timing not yet measured on the deployed instance).
- **Each guide** has these parts:
  - A verdict: difficulty, hands-on time, approval wait, time to production.
  - What works before approval, and how the path changes per scenario.
  - Ordered steps, each owned by **an agent**, **you** or **the provider**.
  - Requirements and why they matter, and blockers with how to proceed.
  - An agent-vs-human split.
  - An explicit "not confirmed" list and a numbered source list.
- **Evidence labels** on every verdict, step and requirement:
  - `tested`: done by hand.
  - `sourced`: backed by a cited page that was actually read.
  - `inferred`: reasoned from sources but not stated in them.
  - `uncertain`: could not be confirmed.
- **Sharing**:
  - A live guide is compressed into the URL fragment (`/g#…`), so the link is the whole guide. No database is needed, and the server never stores it.
  - Copy as Markdown, or download a `.md` file.

## Setup

```bash
npm install
cp .env.example .env.local   # set ANTHROPIC_API_KEY or GEMINI_API_KEY (never commit it)
npm run dev                  # http://localhost:3000
```

| Command | What it checks |
|---|---|
| `npm test` | Unit tests for the Composio list parser/lookup, the evidence validator, provider choice and Gemini source extraction |
| `npm run typecheck` | Type errors |
| `npm run validate-guides` | Every library guide parses against the schema, and the evidence rules make no changes |

Deploy: Vercel with `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` set. `/api/generate` streams for up to 300 s (`maxDuration`).

**Model provider is chosen at run time** (`pickProvider` in `lib/agent.ts`): `LLM_PROVIDER` (`anthropic` | `gemini`) wins if set; otherwise the provider whose key is set, Anthropic first. Gemini runs on the `v1beta` API (where URL context and search grounding live) and tries `GEMINI_MODEL` if set, then `gemini-flash-latest`, then `gemini-2.5-flash`, skipping any model that returns 404. The guide's review note names the provider and model that wrote it.

## Key decisions

1. **The use case decides the guide.** Every prior take on this problem I found treats each app as having one difficulty. Asking for capabilities and audience produces a different, more useful answer, for example "Gmail, read, public" versus "Gmail, send, my org".
2. **"Do you even need your own app?" comes first.** The app parses Composio's public managed-auth list (`docs.composio.dev/toolkits/managed-auth.md`) and shows the result before research begins. It fails open: an `unknown` result is shown instead of an error.
3. **Research and composition are separate steps.**
   - Stage 1 is Claude (`claude-opus-5-5`) with server-side `web_search` and `web_fetch`. The prompt tells it to find the provider's *own* current docs. It warns against sibling products and legacy pages, which are the main source of errors I saw in prior art, and asks for follow-up searches on gaps.
   - On Gemini, stage 1 uses Google Search grounding plus the URL context tool, then a second pass reads the official pages search pointed at, so notes rest on pages read rather than snippets. Only URLs the URL tool retrieved successfully become sources.
   - Stage 2 turns the notes into a schema-validated guide (zod, structured outputs; on Gemini a JSON schema generated from the same zod type, re-validated with zod).
4. **Code assigns sources, not the model.** The source list is built from the pages the agent actually fetched. A deterministic validator (`lib/validate.ts`, unit-tested) then does three things:
   - Removes citations to anything not retrieved.
   - Downgrades `sourced` with no surviving source to `inferred`.
   - Turns any `tested` claim in a live guide into `inferred`, since the live agent only reads docs.

   Adjustments are shown in the research log.
5. **Share links are untrusted input.** Opening `/g#…` re-parses the guide, treats it as live whatever it claims, keeps only http(s) sources, re-runs the evidence rules and caps the decoded size. A crafted link cannot pass itself off as a library guide or claim `tested`.
6. **Library guides are held to the same rules.** `npm run validate-guides` runs the same validator over them.

## Verification

The five library guides were written on 2026-12-04 from the official docs, with 8–11 sources each. Every `sourced` claim cites a page that was read. Notable findings, with what changed versus common assumptions:

- **GitHub**:
  - There is no OAuth-app review step. The real gate is on the customer side: org OAuth-app access restrictions are on by default and need an owner's approval.
  - Expiring user tokens last 8 hours, with a 6-month refresh token.
  - Redirect URLs containing a fragment are rejected from 2027-02-01.
  - The Marketplace requirements page returned 404, so Marketplace listing claims are marked uncertain.
- **Slack**:
  - Unlisted apps created from 2025-05-29 are throttled on `conversations.history`/`replies`: 1 request per minute, 15 objects.
  - The Marketplace needs 10+ active installs and has a long review: up to 10 business days preliminary, plus a functional review that can take weeks.
  - Token rotation cannot be turned off once enabled.
- **Gmail**:
  - `gmail.readonly`, `modify`, `compose`, `insert`, `metadata` and `settings.basic` are *restricted* and need a yearly CASA assessment. `gmail.send` is *sensitive*.
  - Unverified apps have a lifetime cap of 100 users, and refresh tokens in testing mode expire after 7 days.
- **HubSpot**:
  - The developer-projects (CLI) flow is current. Legacy public apps can no longer be created as of 2026-06-23.
  - Unlisted distribution is capped at 25 installs.
  - A Marketplace listing needs 3 unaffiliated installs, plus review and a security questionnaire.
- **LinkedIn**:
  - Company Page posting needs the vetted Community Management API: a legal entity, a verified business email and Page super-admin verification.
  - Approval goes through a Development tier, then a Standard tier that requires a screencast.
  - No wait times are published.

**Still unverified** (each one is listed in its guide's "not confirmed" section):

- The CASA cost range.
- Whether Gmail exempts Internal apps.
- HubSpot v3 token lifetimes.
- GitHub Marketplace requirements.
- Real-world approval durations, wherever providers publish none.

**Not hands-on tested.** I did not register apps or go through any review, so no claim carries the `tested` label. Live guides are produced by a model, are marked unreviewed, and should be checked against their cited sources.

## Limitations

- No persistence: live guides exist only in their share link. Long guides make long URLs (several KB after compression).
- Rate limits (8 runs per hour per IP, 150 per day overall) live in memory per server instance. They guard against accidents and casual abuse, not a determined attacker.
- A live run costs real tokens. Searches and page reads are capped per run (about 6 and 8; each continuation turn gets at least one more), and the run stops if the client disconnects.
- Docs sites that render only with JavaScript may fetch poorly, which leaves more claims marked `uncertain`.
- The request uses Anthropic's server-side fallback beta (`fallbacks: "default"`): if the primary model declines, a fallback model may answer.
- Provider policies change. Every guide shows the date it was checked.

## Prior art (ideas only, no code reused)

I read these public implementations of the same brief for ideas before building. None of their code is used here. They have no license, so all rights stay with their authors.

- `code-infected/oauth-guide-agent`
- `Anmolas1402/oauth-fieldguide`
- `Bittu25/composio-oauth-guides`: the URL-fragment sharing idea
- OAuth Pathfinder

Market references: Nango's provider setup guides, Composio's managed-auth directory, and WorkOS's write-ups on approval timelines.

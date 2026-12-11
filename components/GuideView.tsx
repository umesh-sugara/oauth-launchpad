import { AUDIENCE_LABEL, CAPABILITY_LABEL, type Evidence, type Guide, type Source } from "@/lib/schema";
import { GuideActions } from "./GuideActions";

export const DIFF_LABEL = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" } as const;
const OWNER_LABEL = { agent: "Agent can do", you: "You", provider: "Provider" } as const;
const EVIDENCE_HELP: Record<Evidence, string> = {
  tested: "Someone performed this step",
  sourced: "Stated in a provider page listed below",
  inferred: "Reasoned from the sources, not stated outright",
  uncertain: "Could not be confirmed",
};

export function DifficultyBadge({ d }: { d: Guide["verdict"]["difficulty"] }) {
  return <span className={`badge d-${d}`}>{DIFF_LABEL[d]}</span>;
}

function Ev({ e }: { e: Evidence }) {
  return (
    <span className={`ev ev-${e}`} title={EVIDENCE_HELP[e]}>
      {e}
    </span>
  );
}

function Cites({ ids, sources }: { ids: number[]; sources: Source[] }) {
  if (!ids.length) return null;
  return (
    <span className="cites">
      {ids.map((id) => {
        const s = sources.find((x) => x.id === id);
        return s ? (
          <a key={id} href={s.url} target="_blank" rel="noreferrer" title={s.title}>
            [{id}]
          </a>
        ) : null;
      })}
    </span>
  );
}

export function GuideView({ guide: g, shareUrl }: { guide: Guide; shareUrl?: string }) {
  const managed = g.composio.managed;
  return (
    <article className="guide">
      <header className="guide-head">
        <div>
          <p className="eyebrow">{g.kind === "curated" ? "Library guide" : "Generated live"} · checked {g.checked_on}</p>
          <h1>{g.app}</h1>
          <p className="usecase">
            For: {g.use_case.capabilities.map((c) => CAPABILITY_LABEL[c]).join(" · ")} — {AUDIENCE_LABEL[g.use_case.audience]}
          </p>
        </div>
        <GuideActions guide={g} shareUrl={shareUrl} />
      </header>

      <section className="verdict">
        <div className="verdict-top">
          <DifficultyBadge d={g.verdict.difficulty} />
          <Ev e={g.verdict.evidence} />
          <Cites ids={g.verdict.source_ids} sources={g.sources} />
        </div>
        <p className="summary">{g.verdict.summary}</p>
        <div className="stats">
          <div><span>Hands-on time</span><strong>{g.verdict.hands_on_time}</strong></div>
          <div><span>Approval wait</span><strong>{g.verdict.approval_wait}</strong></div>
          <div><span>Time to production</span><strong>{g.verdict.time_to_production}</strong></div>
        </div>
      </section>

      <section className={`callout managed-${managed}`}>
        <h2>Do you need your own OAuth app yet?</h2>
        <p>{g.composio.note}</p>
      </section>

      {g.works_before_approval.length > 0 && (
        <section>
          <h2>What works before any approval</h2>
          <ul>{g.works_before_approval.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </section>
      )}

      {g.scenarios.length > 0 && (
        <section>
          <h2>If your use case is different</h2>
          <table className="scenarios">
            <thead><tr><th>Scenario</th><th>Difficulty</th><th>Approval wait</th><th>What changes</th></tr></thead>
            <tbody>
              {g.scenarios.map((s, i) => (
                <tr key={i}>
                  <td>{s.scenario}</td>
                  <td><DifficultyBadge d={s.difficulty} /></td>
                  <td>{s.approval_wait}</td>
                  <td>{s.what_changes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2>Steps</h2>
        <ol className="steps">
          {g.steps.map((s, i) => (
            <li key={i} className={`owner-${s.owner}`}>
              <div className="step-head">
                <strong>{s.title}</strong>
                <span className={`owner o-${s.owner}`}>{OWNER_LABEL[s.owner]}</span>
                <span className="time">{s.time}</span>
                <Ev e={s.evidence} />
                <Cites ids={s.source_ids} sources={g.sources} />
              </div>
              <p>{s.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2>Requirements and nuances</h2>
        <ul className="reqs">
          {g.requirements.map((r, i) => (
            <li key={i}>
              <strong>{r.item}</strong> <Ev e={r.evidence} /> <Cites ids={r.source_ids} sources={g.sources} />
              <p>{r.why_it_matters}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>If you hit a blocker</h2>
        <ul className="reqs">
          {g.blockers.map((b, i) => (
            <li key={i}>
              <strong>{b.blocker}</strong> <Cites ids={b.source_ids} sources={g.sources} />
              <p>{b.how_to_proceed}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="split">
        <div>
          <h2>What an agent can do for you</h2>
          <ul>{g.agent_can_do.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
        <div>
          <h2>Where you take over</h2>
          <ul>{g.you_must_do.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      </section>

      <section className="callout uncertain">
        <h2>Not confirmed</h2>
        <ul>{g.uncertain.map((u, i) => <li key={i}>{u}</li>)}</ul>
      </section>

      <section>
        <h2>Sources</h2>
        <p className="muted">{g.review_note}</p>
        <ol className="sources">
          {g.sources.map((s) => (
            <li key={s.id} value={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span className="muted">{s.url}</span>
            </li>
          ))}
        </ol>
        <p className="muted legend">
          Evidence labels: <Ev e="tested" /> {EVIDENCE_HELP.tested} · <Ev e="sourced" /> {EVIDENCE_HELP.sourced} ·{" "}
          <Ev e="inferred" /> {EVIDENCE_HELP.inferred} · <Ev e="uncertain" /> {EVIDENCE_HELP.uncertain}
        </p>
      </section>
    </article>
  );
}

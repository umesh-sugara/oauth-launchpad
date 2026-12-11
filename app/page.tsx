import Link from "next/link";
import { DifficultyBadge } from "@/components/GuideView";
import { LookupForm } from "@/components/LookupForm";
import { loadLibrary } from "@/lib/library";

export default function Home() {
  const library = loadLibrary();
  return (
    <>
      <section className="hero">
        <h1>Will your OAuth app take an afternoon or two months?</h1>
        <p className="lede">
          Before your agent&apos;s users can connect an app, you may need your own OAuth app with that provider, and
          sometimes its approval. How hard that is depends on <strong>what your agent does</strong> and{" "}
          <strong>who connects</strong>: Gmail send-only is a short review, Gmail inbox reading needs a paid security
          assessment. Tell us both and get your path.
        </p>
      </section>

      <div className="home-grid">
        <LookupForm />
        <aside className="library">
          <h2>Library</h2>
          <p className="muted small">Checked against the provider&apos;s official docs. Each one lists what is still unconfirmed.</p>
          <ul>
            {library.map((g) => (
              <li key={g.slug}>
                <Link href={`/guides/${g.slug}`}>
                  <div className="lib-top">
                    <strong>{g.app}</strong>
                    <DifficultyBadge d={g.verdict.difficulty} />
                  </div>
                  <p>{g.verdict.summary}</p>
                  <p className="muted small">
                    Approval wait: {g.verdict.approval_wait} · {g.sources.length} sources
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <section className="how">
        <h2>How a guide is made</h2>
        <ol>
          <li><strong>Do you even need your own app?</strong> We check Composio&apos;s managed OAuth app list first; if a managed app exists you can ship today and register your own later.</li>
          <li><strong>Research.</strong> Claude searches for the provider&apos;s own developer docs and reads the pages on registration, scopes, review and limits. You see every search and page as it happens.</li>
          <li><strong>Write.</strong> A second pass turns the notes into a fixed format: verdict, timeline, steps owned by you / an agent / the provider, blockers, and open questions.</li>
          <li><strong>Check.</strong> Code, not the model, attaches the sources from pages actually read. Citations to anything else are removed, and an unsupported &quot;sourced&quot; claim is downgraded.</li>
        </ol>
      </section>
    </>
  );
}

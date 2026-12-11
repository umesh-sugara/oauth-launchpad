"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { GuideView } from "@/components/GuideView";
import { LookupForm } from "@/components/LookupForm";
import type { AgentEvent } from "@/lib/agent";
import { Audience, Capability, type Guide } from "@/lib/schema";
import { encodeGuide } from "@/lib/share";

type Row = { icon: string; text: string; tone?: "ok" | "bad" };

function describe(e: AgentEvent): Row | null {
  switch (e.type) {
    case "status": return { icon: "•", text: e.message };
    case "composio": return { icon: e.managed === "yes" ? "✓" : "○", text: `Composio managed app: ${e.managed}`, tone: e.managed === "yes" ? "ok" : undefined };
    case "search": return { icon: "⌕", text: `Search: ${e.query}` };
    case "search_result": return e.error ? { icon: "✗", text: `Search failed (${e.error})`, tone: "bad" } : { icon: " ", text: `${e.count} results` };
    case "fetch": return { icon: "↓", text: `Reading ${e.url}` };
    case "fetch_result": return e.ok ? { icon: "✓", text: `Read: ${e.title ?? e.url}`, tone: "ok" } : { icon: "✗", text: `Could not read ${e.url} (${e.error})`, tone: "bad" };
    case "adjustments": return { icon: "!", text: `Evidence check adjusted ${e.items.length} claim(s): ${e.items.slice(0, 3).join("; ")}${e.items.length > 3 ? "…" : ""}` };
    case "error": return { icon: "✗", text: e.message, tone: "bad" };
    default: return null;
  }
}

function Generate() {
  const params = useSearchParams();
  const app = params.get("app") ?? "";
  const capabilities = (params.get("caps") ?? "read,write").split(",").filter((c) => Capability.safeParse(c).success) as Capability[];
  const audParsed = Audience.safeParse(params.get("aud"));
  const audience = audParsed.success ? audParsed.data : "public";

  const [rows, setRows] = useState<Row[]>([]);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [shareUrl, setShareUrl] = useState<string>();
  const [failed, setFailed] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (!app || started.current) return;
    started.current = true;
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);

    (async () => {
      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app, capabilities, audience }),
        });
        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error ?? `Request failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        let done = false;
        let sawGuide = false;
        let sawError = false;
        const handle = async (line: string) => {
          if (!line.trim()) return;
          let e: AgentEvent;
          try {
            e = JSON.parse(line) as AgentEvent;
          } catch {
            return; // one damaged line must not discard the events after it
          }
          if (e.type === "guide") {
            sawGuide = true;
            setGuide(e.guide);
            const frag = await encodeGuide(e.guide);
            setShareUrl(`${window.location.origin}/g#${frag}`);
            window.history.replaceState(null, "", `/g#${frag}`);
          } else if (e.type === "error") {
            sawError = true;
            setFailed(e.message);
          }
          const row = describe(e);
          if (row) setRows((r) => [...r, row]);
        };
        while (!done) {
          const chunk = await reader.read();
          done = chunk.done;
          buf += dec.decode(chunk.value ?? new Uint8Array(), { stream: !done });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) await handle(line);
        }
        await handle(buf);
        if (!sawGuide && !sawError) {
          setFailed("The agent stopped before finishing (it may have hit the time limit).");
          setRows((r) => [...r, { icon: "✗", text: "Stream ended without a guide.", tone: "bad" }]);
        }
      } catch (err) {
        setFailed(err instanceof Error ? err.message : "Connection lost.");
        setRows((r) => [...r, { icon: "✗", text: "Connection to the agent dropped.", tone: "bad" }]);
      } finally {
        clearInterval(timer);
      }
    })();
    return () => clearInterval(timer);
  }, [app]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app) return <LookupForm />;

  return (
    <>
      {!guide && (
        <section className="progress">
          <h1>Investigating {app}</h1>
          <p className="muted">
            {failed ? "Stopped." : `Working… ${elapsed}s`} The agent reads the provider&apos;s docs; every search and page appears below.
          </p>
          <ul className="log">
            {rows.map((r, i) => (
              <li key={i} className={r.tone}>
                <span className="icon">{r.icon}</span> {r.text}
              </li>
            ))}
            {!failed && <li className="pulse">…</li>}
          </ul>
          {failed && (
            <p>
              <button className="primary" onClick={() => window.location.reload()}>Try again</button>{" "}
              <Link href="/">Back</Link>
            </p>
          )}
        </section>
      )}
      {guide && (
        <>
          <details className="log-done">
            <summary>Research log: {rows.length} events in {elapsed}s</summary>
            <ul className="log">{rows.map((r, i) => <li key={i} className={r.tone}><span className="icon">{r.icon}</span> {r.text}</li>)}</ul>
          </details>
          <GuideView guide={guide} shareUrl={shareUrl} />
        </>
      )}
    </>
  );
}

export default function GeneratePage() {
  return (
    <Suspense>
      <Generate />
    </Suspense>
  );
}

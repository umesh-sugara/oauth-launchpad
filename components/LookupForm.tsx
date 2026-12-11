"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AUDIENCE_LABEL, CAPABILITY_LABEL, type Audience, type Capability } from "@/lib/schema";

const CAPS = Object.keys(CAPABILITY_LABEL) as Capability[];
const AUDS = Object.keys(AUDIENCE_LABEL) as Audience[];

export function LookupForm({ initialApp = "" }: { initialApp?: string }) {
  const router = useRouter();
  const [app, setApp] = useState(initialApp);
  const [caps, setCaps] = useState<Capability[]>(["read", "write"]);
  const [aud, setAud] = useState<Audience>("public");

  const toggle = (c: Capability) => setCaps((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (app.trim().length < 2 || caps.length === 0) return;
    const q = new URLSearchParams({ app: app.trim(), caps: caps.join(","), aud });
    router.push(`/generate?${q}`);
  };

  return (
    <form className="lookup" onSubmit={submit}>
      <label className="field">
        <span>App name or website</span>
        <input
          value={app}
          onChange={(e) => setApp(e.target.value)}
          placeholder="e.g. Xero, Zoom, notion.so"
          autoFocus
          required
          minLength={2}
        />
      </label>
      <fieldset>
        <legend>What does your agent need to do?</legend>
        {CAPS.map((c) => (
          <label key={c} className="chip">
            <input type="checkbox" checked={caps.includes(c)} onChange={() => toggle(c)} /> {CAPABILITY_LABEL[c]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Who will connect their account?</legend>
        {AUDS.map((a) => (
          <label key={a} className="chip">
            <input type="radio" name="aud" checked={aud === a} onChange={() => setAud(a)} /> {AUDIENCE_LABEL[a]}
          </label>
        ))}
      </fieldset>
      <button type="submit" className="primary" disabled={caps.length === 0}>
        Investigate and write my guide
      </button>
      <p className="muted small">
        An agent searches and reads the provider&apos;s own docs while you watch, then writes a guide with a source behind
        each claim. Usually 1–3 minutes.
      </p>
    </form>
  );
}

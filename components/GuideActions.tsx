"use client";

import { useState } from "react";
import { guideToMarkdown } from "@/lib/markdown";
import type { Guide } from "@/lib/schema";

export function GuideActions({ guide, shareUrl }: { guide: Guide; shareUrl?: string }) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 1800);
  };

  const download = () => {
    const blob = new Blob([guideToMarkdown(guide)], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${guide.slug}-oauth-guide.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="actions">
      <button onClick={() => copy(shareUrl ?? window.location.href, "link")}>
        {copied === "link" ? "Link copied" : "Copy share link"}
      </button>
      <button onClick={() => copy(guideToMarkdown(guide), "md")}>{copied === "md" ? "Copied" : "Copy as Markdown"}</button>
      <button onClick={download}>Download .md</button>
    </div>
  );
}

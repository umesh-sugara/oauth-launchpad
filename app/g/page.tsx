"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GuideView } from "@/components/GuideView";
import type { Guide } from "@/lib/schema";
import { openSharedGuide } from "@/lib/share";

/** A shared live guide: the whole guide lives in the URL fragment. */
export default function SharedGuide() {
  const [guide, setGuide] = useState<Guide | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const frag = window.location.hash.slice(1);
    if (!frag) return setError("This link has no guide in it.");
    openSharedGuide(frag)
      .then(setGuide)
      .catch(() => setError("This link is damaged, incomplete or from an older version."));
  }, []);

  if (error)
    return (
      <p>
        {error} <Link href="/">Generate a new guide</Link>
      </p>
    );
  if (!guide) return <p className="muted">Opening guide…</p>;
  return <GuideView guide={guide} shareUrl={typeof window !== "undefined" ? window.location.href : undefined} />;
}

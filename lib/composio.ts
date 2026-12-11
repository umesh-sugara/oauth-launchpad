import type { ComposioStatus } from "./schema";

/**
 * Composio publishes which OAuth toolkits come with a Composio-managed app.
 * If one exists, a developer may not need to register their own OAuth app
 * at all yet. This is read deterministically: no model involved.
 */
export const MANAGED_AUTH_URL = "https://docs.composio.dev/toolkits/managed-auth.md";

export interface Toolkit {
  name: string;
  slug: string;
}
export interface ManagedList {
  managed: Toolkit[];
  byo: Toolkit[];
}

const ROW = /^\|\s*\[([^\]]+)\]\([^)]*\)\s*\|\s*`([^`]+)`\s*\|/;

export function parseManagedList(md: string): ManagedList {
  const out: ManagedList = { managed: [], byo: [] };
  let section: keyof ManagedList | null = null;
  for (const line of md.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      const h = line.toLowerCase();
      section = h.includes("managed oauth available") ? "managed" : h.includes("bring your own") ? "byo" : null;
      continue;
    }
    const m = section && ROW.exec(line);
    if (section && m) out[section].push({ name: m[1].trim(), slug: m[2].trim() });
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** "https://www.xero.com/" -> "xero"; "Google Calendar" -> "googlecalendar". */
function normalizeInput(input: string): string {
  const s = input.trim();
  if (/^https?:\/\//i.test(s) || /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(s)) {
    const host = s.replace(/^https?:\/\//i, "").split("/")[0].replace(/^www\./, "");
    const labels = host.split(".");
    return norm(labels.length > 1 ? labels[labels.length - 2] : labels[0]);
  }
  return norm(s);
}

function find(list: Toolkit[], key: string): Toolkit | undefined {
  return list.find((t) => norm(t.name) === key || norm(t.slug) === key);
}

export function lookupComposio(list: ManagedList, input: string): ComposioStatus {
  const key = normalizeInput(input);
  const managed = find(list.managed, key);
  if (managed) {
    return {
      managed: "yes",
      toolkit: managed.slug,
      note: `Composio provides a managed OAuth app for ${managed.name}. You can let users connect today without registering your own app; register your own when you need your brand on the consent screen, custom scopes, or your own rate limits.`,
    };
  }
  const byo = find(list.byo, key);
  if (byo) {
    return {
      managed: "no",
      toolkit: byo.slug,
      note: `Composio supports ${byo.name} but has no managed OAuth app for it, so you must register your own OAuth app and paste its client ID and secret into an auth config.`,
    };
  }
  return {
    managed: "unknown",
    toolkit: null,
    note: "Not found in Composio's OAuth toolkit list (it may use API keys, or go by another name). Plan on registering your own OAuth app.",
  };
}

let cache: { at: number; list: ManagedList } | null = null;

/** Fetch the live list; cached for an hour. Returns null when unreachable. */
export async function fetchManagedList(): Promise<ManagedList | null> {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.list;
  try {
    const res = await fetch(MANAGED_AUTH_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const list = parseManagedList(await res.text());
    if (list.managed.length === 0) return null;
    cache = { at: Date.now(), list };
    return list;
  } catch {
    return null;
  }
}

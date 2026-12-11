import { Guide } from "./schema";
import { finalizeEvidence } from "./validate";

// A live guide travels inside the URL fragment (deflate + base64url), so a
// shared link works without a database and the fragment never reaches a server.

const toB64Url = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64Url = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeGuide(guide: Guide): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(guide));
  return toB64Url(await pipe(raw, new CompressionStream("deflate-raw")));
}

const MAX_FRAGMENT = 200_000;
const MAX_DECODED = 1_000_000;

async function inflateBounded(bytes: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECODED) {
      await reader.cancel();
      throw new Error("Shared guide is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) (out.set(c, o), (o += c.length));
  return out;
}

/**
 * Open a share link. The fragment is untrusted input, so it is treated as a
 * live guide whatever it claims: only http(s) sources survive, and the same
 * evidence rules as a fresh run are applied again.
 */
export async function openSharedGuide(fragment: string): Promise<Guide> {
  if (fragment.length > MAX_FRAGMENT) throw new Error("Shared guide is too large.");
  const raw = JSON.parse(new TextDecoder().decode(await inflateBounded(fromB64Url(fragment))));
  const g = Guide.parse(raw);
  const sources = g.sources.filter((s) => /^https?:\/\//i.test(s.url));
  const { guide } = finalizeEvidence(g, sources, "live");
  return { ...g, ...guide, kind: "live", sources };
}

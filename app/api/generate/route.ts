import { z } from "zod";
import { generateGuide, type AgentEvent } from "@/lib/agent";
import { Audience, Capability } from "@/lib/schema";

export const runtime = "nodejs";
export const maxDuration = 300;

const Body = z.object({
  app: z.string().trim().min(2).max(120),
  capabilities: z.array(Capability).min(1).max(4),
  audience: Audience,
});

// Each run spends model tokens, so cap runs per client in memory.
// Resets when the instance restarts; fine for a demo, not for production.
const WINDOW_MS = 60 * 60 * 1000;
const MAX_RUNS = 8;
const runs = new Map<string, number[]>();

const MAX_RUNS_PER_DAY = 150; // all clients together, per instance
let day = { start: Date.now(), count: 0 };

function allow(ip: string): boolean {
  const now = Date.now();
  if (now - day.start > 24 * WINDOW_MS) day = { start: now, count: 0 };
  if (day.count >= MAX_RUNS_PER_DAY) return false;
  for (const [k, ts] of runs) if (now - ts[ts.length - 1] > WINDOW_MS) runs.delete(k);
  const recent = (runs.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_RUNS) return false;
  recent.push(now);
  runs.set(ip, recent);
  day.count++;
  return true;
}

// Prefer headers the platform (Vercel) sets over the client-supplied X-Forwarded-For.
function clientIp(req: Request): string {
  const h = req.headers;
  return (
    h.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "local"
  );
}

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter an app name (2-120 characters)." }, { status: 400 });

  if (!allow(clientIp(req))) return Response.json({ error: "Rate limit reached: try again later." }, { status: 429 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (e: AgentEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          open = false; // the client went away
        }
      };
      try {
        await generateGuide(parsed.data, emit, undefined, req.signal);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Generation failed.";
        console.error("generate failed:", message);
        emit({ type: "error", message });
      } finally {
        if (open) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

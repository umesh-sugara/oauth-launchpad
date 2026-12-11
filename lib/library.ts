import fs from "node:fs";
import path from "node:path";
import { Guide } from "./schema";

const DIR = path.join(process.cwd(), "data", "guides");

/** Curated guides are committed JSON, validated against the shared schema on load. */
export function loadLibrary(): Guide[] {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => Guide.parse(JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"))))
    .sort((a, b) => a.app.localeCompare(b.app));
}

export function loadGuide(slug: string): Guide | undefined {
  return loadLibrary().find((g) => g.slug === slug);
}

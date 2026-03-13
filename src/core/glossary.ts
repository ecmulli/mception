import yaml from "js-yaml";
import fs from "node:fs";
import type { GlossaryEntry } from "./types.js";

interface GlossaryFile {
  terms: {
    term: string;
    definition: string;
    aliases?: string[];
    related_models?: string[];
  }[];
}

export function loadGlossary(filePath: string): GlossaryEntry[] {
  if (!fs.existsSync(filePath)) {
    console.error(`Warning: Glossary file not found at ${filePath}`);
    return [];
  }

  const content = fs.readFileSync(filePath, "utf8");
  let doc: GlossaryFile;
  try {
    doc = yaml.load(content) as GlossaryFile;
  } catch (err) {
    console.error(
      `Warning: Failed to parse glossary YAML: ${err instanceof Error ? err.message : err}`
    );
    return [];
  }

  if (!doc || !Array.isArray(doc.terms)) return [];

  return doc.terms.map((t) => ({
    term: t.term,
    definition: t.definition,
    aliases: t.aliases || [],
    relatedModels: t.related_models || [],
  }));
}

export function searchGlossary(
  entries: GlossaryEntry[],
  query?: string
): GlossaryEntry[] {
  if (!query) return entries;

  const q = query.toLowerCase();
  return entries.filter(
    (e) =>
      e.term.toLowerCase().includes(q) ||
      e.definition.toLowerCase().includes(q) ||
      e.aliases.some((a) => a.toLowerCase().includes(q))
  );
}

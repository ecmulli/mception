import yaml from "js-yaml";
import fs from "node:fs";
import type { ExampleQuery } from "./types.js";

interface ExamplesFile {
  examples: {
    question: string;
    sql: string;
    dataset?: string;
    notes?: string;
  }[];
}

export function loadExamples(filePath: string): ExampleQuery[] {
  if (!fs.existsSync(filePath)) {
    console.error(`Warning: Examples file not found at ${filePath}`);
    return [];
  }

  const content = fs.readFileSync(filePath, "utf8");
  let doc: ExamplesFile;
  try {
    doc = yaml.load(content) as ExamplesFile;
  } catch (err) {
    console.error(
      `Warning: Failed to parse examples YAML: ${err instanceof Error ? err.message : err}`
    );
    return [];
  }

  if (!doc || !Array.isArray(doc.examples)) return [];

  return doc.examples.map((e) => ({
    question: e.question,
    sql: e.sql,
    dataset: e.dataset,
    notes: e.notes,
  }));
}

export function getExamplesForDataset(
  examples: ExampleQuery[],
  datasetName: string
): ExampleQuery[] {
  return examples.filter((e) => e.dataset === datasetName);
}

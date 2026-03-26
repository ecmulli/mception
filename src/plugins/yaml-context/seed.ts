import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const SEED_FILES: Record<string, Record<string, unknown>> = {
  "glossary.yml": { terms: [] },
  "routing-hints.yml": { hints: [] },
  "examples.yml": { examples: [] },
};

/**
 * Create seed YAML files in the context directory if they don't exist.
 * Called during plugin initialization.
 */
export function seedContextFiles(contextDir: string): void {
  fs.mkdirSync(contextDir, { recursive: true });

  for (const [filename, content] of Object.entries(SEED_FILES)) {
    const filePath = path.join(contextDir, filename);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, yaml.dump(content), "utf8");
      console.error(`Created seed file: ${filePath}`);
    }
  }
}

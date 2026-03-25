import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// ---------------------------------------------------------------------------
// Snake_case ↔ camelCase helpers
// ---------------------------------------------------------------------------

function snakeToCamel(s: string): string {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

function camelToSnake(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function mapKeys(
  obj: Record<string, unknown>,
  fn: (key: string) => string
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[fn(key)] = value;
  }
  return result;
}

/** Convert a snake_case YAML object to camelCase TypeScript object. */
export function fromYaml<T>(obj: Record<string, unknown>): T {
  return mapKeys(obj, snakeToCamel) as T;
}

/** Convert a camelCase TypeScript object to snake_case YAML object. */
export function toYaml(obj: Record<string, unknown>): Record<string, unknown> {
  return mapKeys(obj, camelToSnake);
}

// ---------------------------------------------------------------------------
// Read / Write
// ---------------------------------------------------------------------------

/**
 * Read a YAML file and return the array under `key`.
 * Returns empty array if file doesn't exist or key is missing.
 */
export function readYamlArray<T>(filePath: string, key: string): T[] {
  if (!fs.existsSync(filePath)) return [];

  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = yaml.load(raw) as Record<string, unknown> | null;
  if (!parsed || !Array.isArray(parsed[key])) return [];

  return (parsed[key] as Record<string, unknown>[]).map((item) =>
    fromYaml<T>(item)
  );
}

/**
 * Write an entire array to a YAML file under `key`.
 * Uses atomic write: write to .tmp, then rename.
 */
export function writeYamlArray(
  filePath: string,
  key: string,
  entries: Record<string, unknown>[]
): void {
  const data = { [key]: entries.map((e) => toYaml(e)) };
  const yamlStr = yaml.dump(data, { lineWidth: -1, noRefs: true });

  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, yamlStr, "utf8");
  fs.renameSync(tmpPath, filePath);
}

/**
 * Append a single entry to a YAML array file.
 * Reads the current file, pushes the entry, writes atomically.
 */
export function appendToYamlArray(
  filePath: string,
  key: string,
  entry: Record<string, unknown>
): void {
  const raw = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8")
    : "";
  const parsed = (yaml.load(raw) as Record<string, unknown> | null) ?? {};
  const arr = Array.isArray(parsed[key]) ? (parsed[key] as unknown[]) : [];

  arr.push(toYaml(entry));
  parsed[key] = arr;

  const yamlStr = yaml.dump(parsed, { lineWidth: -1, noRefs: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, yamlStr, "utf8");
  fs.renameSync(tmpPath, filePath);
}

// ---------------------------------------------------------------------------
// Write lock (serialize concurrent writes)
// ---------------------------------------------------------------------------

let writeLock = Promise.resolve();

/**
 * Execute a write operation with an in-process lock.
 * Prevents concurrent reads/writes from corrupting YAML files.
 */
export function withWriteLock<T>(fn: () => T): Promise<T> {
  const next = writeLock.then(fn);
  writeLock = next.then(
    () => {},
    () => {}
  );
  return next;
}

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// ---------------------------------------------------------------------------
// Config types
// ---------------------------------------------------------------------------

export interface PluginConfigEntry {
  /** npm package name or local path (for installed plugins) */
  package?: string;
  /** Plugin name (for inline remote-mcp or custom plugins) */
  name?: string;
  /** Plugin type (required for inline plugins, inferred for packages) */
  type?: "remote-mcp";
  /** Transport for remote-mcp: "http" (default) or "stdio" (local process) */
  transport?: "http" | "stdio";
  /** Remote MCP URL (for http transport) */
  url?: string;
  /** Command to spawn (for stdio transport, e.g., "uvx", "npx") */
  command?: string;
  /** Command arguments (for stdio transport) */
  args?: string[];
  /** Environment variables for spawned process (for stdio transport) */
  env?: Record<string, string>;
  /** Tool prefix (for inline remote-mcp) */
  toolPrefix?: string;
  /** Auth headers (for http transport) */
  headers?: Record<string, string>;
  /** Refresh interval in ms (for inline remote-mcp) */
  refreshIntervalMs?: number;
  /** Routing keywords (for inline remote-mcp) */
  routingKeywords?: string[];
  /** Plugin-specific config values */
  config?: Record<string, unknown>;
}

export interface MceptionConfig {
  /** Project name */
  name: string;
  /** Transport mode */
  transport: "stdio" | "http";
  /** HTTP server options */
  http: {
    port: number;
  };
  /** Learning system config */
  learning: {
    enabled: boolean;
    storagePath: string;
  };
  /** Analysis guardrails config */
  analysis: {
    smallNThreshold: number;
    nullColumnWarning: boolean;
    asymmetricWindowWarning: boolean;
  };
  /** Installed plugins */
  plugins: PluginConfigEntry[];
}

// ---------------------------------------------------------------------------
// Config loading
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: MceptionConfig = {
  name: "mception",
  transport: "stdio",
  http: { port: 3000 },
  learning: {
    enabled: true,
    storagePath: "./data/learning",
  },
  analysis: {
    smallNThreshold: 30,
    nullColumnWarning: true,
    asymmetricWindowWarning: true,
  },
  plugins: [],
};

/**
 * Load config from (in priority order):
 * 1. Explicit configPath argument
 * 2. MCEPTION_CONFIG env var (inline YAML string)
 * 3. mception.config.yml file on disk
 * Falls back to defaults if none found.
 * Supports ${ENV_VAR} substitution in string values.
 */
export function loadConfig(configPath?: string): MceptionConfig {
  // Priority 1: MCEPTION_CONFIG env var (inline YAML or base64-encoded YAML)
  if (!configPath && process.env.MCEPTION_CONFIG) {
    let rawConfig = process.env.MCEPTION_CONFIG;

    // Detect base64: no whitespace/colons (YAML always has these)
    if (/^[A-Za-z0-9+/=]+$/.test(rawConfig.trim())) {
      console.error("Loading config from MCEPTION_CONFIG env var (base64)");
      rawConfig = Buffer.from(rawConfig.trim(), "base64").toString("utf8");
    } else {
      console.error("Loading config from MCEPTION_CONFIG env var (inline YAML)");
    }

    const substituted = substituteEnvVars(rawConfig);
    const parsed = yaml.load(substituted) as Record<string, unknown>;
    return applyEnvOverrides(parseConfig(parsed));
  }

  // Priority 2: file on disk
  const resolvedPath = configPath || findConfigFile();

  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    console.error(
      "No mception.config.yml found — using defaults (no plugins configured)."
    );
    return applyEnvOverrides({ ...DEFAULT_CONFIG });
  }

  console.error(`Loading config from ${resolvedPath}`);
  const raw = fs.readFileSync(resolvedPath, "utf8");
  const substituted = substituteEnvVars(raw);
  const parsed = yaml.load(substituted) as Record<string, unknown>;

  return applyEnvOverrides(parseConfig(parsed));
}

/**
 * Parse a raw YAML object into a validated MceptionConfig.
 */
function parseConfig(parsed: Record<string, unknown>): MceptionConfig {
  return {
    name: (parsed.name as string) || DEFAULT_CONFIG.name,
    transport:
      (parsed.transport as MceptionConfig["transport"]) ||
      DEFAULT_CONFIG.transport,
    http: {
      port:
        (parsed.http as Record<string, unknown>)?.port as number ??
        DEFAULT_CONFIG.http.port,
    },
    learning: {
      enabled:
        (parsed.learning as Record<string, unknown>)?.enabled as boolean ??
        DEFAULT_CONFIG.learning.enabled,
      storagePath:
        ((parsed.learning as Record<string, unknown>)?.storagePath as string) ||
        DEFAULT_CONFIG.learning.storagePath,
    },
    analysis: {
      smallNThreshold:
        (parsed.analysis as Record<string, unknown>)?.smallNThreshold as number ??
        DEFAULT_CONFIG.analysis.smallNThreshold,
      nullColumnWarning:
        (parsed.analysis as Record<string, unknown>)?.nullColumnWarning as boolean ??
        DEFAULT_CONFIG.analysis.nullColumnWarning,
      asymmetricWindowWarning:
        (parsed.analysis as Record<string, unknown>)?.asymmetricWindowWarning as boolean ??
        DEFAULT_CONFIG.analysis.asymmetricWindowWarning,
    },
    plugins: Array.isArray(parsed.plugins)
      ? (parsed.plugins as PluginConfigEntry[])
      : [],
  };
}

/**
 * Find the config file in the current directory.
 */
function findConfigFile(): string | null {
  const candidates = [
    "mception.config.yml",
    "mception.config.yaml",
  ];

  // Search in multiple locations:
  // 1. Current working directory
  // 2. Project root (relative to build/core/config.js → ../../)
  const searchDirs = [
    process.cwd(),
    path.resolve(import.meta.dirname, "..", ".."),
  ];

  for (const dir of searchDirs) {
    for (const name of candidates) {
      const p = path.resolve(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }

  return null;
}

/**
 * Substitute ${ENV_VAR} patterns in a string with environment variable values.
 * Unresolved variables become empty strings.
 */
function substituteEnvVars(text: string): string {
  return text.replace(/\$\{([^}]+)\}/g, (_match, varName: string) => {
    const value = process.env[varName.trim()];
    if (value === undefined) {
      console.error(
        `Warning: Environment variable ${varName.trim()} is not set (referenced in config)`
      );
      return "";
    }
    return value;
  });
}

/**
 * Apply top-level environment variable overrides.
 * These take precedence over config file values.
 */
function applyEnvOverrides(config: MceptionConfig): MceptionConfig {
  if (process.env.TRANSPORT) {
    config.transport = process.env.TRANSPORT as MceptionConfig["transport"];
  }
  if (process.env.PORT || process.env.HTTP_PORT) {
    config.http.port = parseInt((process.env.PORT || process.env.HTTP_PORT)!, 10);
  }
  if (process.env.LEARNING_ENABLED !== undefined) {
    config.learning.enabled = process.env.LEARNING_ENABLED !== "false";
  }
  if (process.env.LEARNING_STORAGE_PATH) {
    config.learning.storagePath = process.env.LEARNING_STORAGE_PATH;
  }
  return config;
}

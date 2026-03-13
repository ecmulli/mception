import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  DatasetDetail,
  GlossaryEntry,
  RoutingHint,
  ExampleQuery,
} from "./types.js";
import type { LearningStore } from "./learning/store.js";
import type { ContextLoader } from "./context-loader.js";

// ---------------------------------------------------------------------------
// Plugin manifest & config
// ---------------------------------------------------------------------------

export type PluginType =
  | "data-source"
  | "metadata-provider"
  | "remote-mcp"
  | "tool-pack";

export interface ConfigField {
  /** Config key name (used in mception.config.yml plugin config block) */
  key: string;
  /** Environment variable name override */
  envVar?: string;
  /** Human-readable description shown during CLI setup */
  description: string;
  /** Whether this field is required for the plugin to function */
  required: boolean;
  /** Default value if not provided */
  default?: string | number | boolean;
  /** Type hint for validation */
  type: "string" | "number" | "boolean" | "url" | "path";
  /** Whether this is a secret (masked in logs, stored in .env) */
  secret?: boolean;
}

export interface PluginManifest {
  /** Unique plugin identifier (e.g., "@mception/clickhouse", "my-custom-plugin") */
  name: string;
  /** Semver version */
  version: string;
  /** Human-readable description */
  description: string;
  /** Plugin type(s) this implements */
  types: PluginType[];
  /** Configuration schema — declares what config keys are needed */
  configSchema: ConfigField[];
  /** Optional dependencies on other plugins (by name) */
  dependencies?: string[];
}

// ---------------------------------------------------------------------------
// Plugin context (injected by framework)
// ---------------------------------------------------------------------------

export interface PluginLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface PluginContext {
  /** Resolved config values for this plugin */
  config: Record<string, string | number | boolean>;
  /** Logger scoped to this plugin */
  logger: PluginLogger;
  /** Access to the learning store (may be null if learning is disabled) */
  learningStore: LearningStore | null;
  /** Path for plugin-specific data storage */
  dataDir: string;
}

// ---------------------------------------------------------------------------
// Tool registration context (passed when registering tools)
// ---------------------------------------------------------------------------

export interface ToolRegistrationContext {
  learningStore: LearningStore | null;
  contextLoader: ContextLoader;
}

// ---------------------------------------------------------------------------
// Base plugin interface
// ---------------------------------------------------------------------------

export interface Plugin {
  /** Plugin manifest (metadata, config schema, etc.) */
  manifest: PluginManifest;
  /** Initialize the plugin. Called once during server startup. */
  initialize(context: PluginContext): Promise<void>;
  /** Graceful shutdown. */
  shutdown(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Data source plugin (e.g., ClickHouse, Postgres, BigQuery)
// ---------------------------------------------------------------------------

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  executionTimeMs: number;
}

export interface QueryOptions {
  limit?: number;
  timeoutMs?: number;
}

export interface EntitySchema {
  name: string;
  columns: { name: string; type: string; description?: string }[];
}

export interface DataSourcePlugin extends Plugin {
  /** Routing identifier — used by the router to direct questions here (e.g., "clickhouse") */
  sourceId: string;
  /** Test connectivity. Throws on failure. */
  testConnection(): Promise<void>;
  /** Execute a read-only query. The plugin is responsible for validation and sandboxing. */
  executeQuery(query: string, options?: QueryOptions): Promise<QueryResult>;
  /** Optional: describe a specific table/entity from live schema. */
  describeEntity?(entityName: string): Promise<EntitySchema>;
  /** Register plugin-specific MCP tools onto the server. */
  registerTools(server: McpServer, context: ToolRegistrationContext): void;
}

// ---------------------------------------------------------------------------
// Metadata provider plugin (e.g., dbt, yaml-context, catalog API)
// ---------------------------------------------------------------------------

export interface MetadataBundle {
  datasets: DatasetDetail[];
  glossary: GlossaryEntry[];
  routingHints: RoutingHint[];
  examples: ExampleQuery[];
}

export interface MetadataProviderPlugin extends Plugin {
  /** Load metadata. Called once during initialization. */
  loadMetadata(): Promise<MetadataBundle>;
}

// ---------------------------------------------------------------------------
// Remote MCP proxy plugin (proxies tools from a remote MCP server)
// ---------------------------------------------------------------------------

export interface RemoteMcpPluginConfig {
  /** Remote MCP server URL */
  url: string;
  /** Tool name prefix (e.g., "analytics_") */
  toolPrefix: string;
  /** Optional auth headers */
  headers?: Record<string, string>;
  /** Refresh interval in ms (default: 5 minutes) */
  refreshIntervalMs?: number;
  /** Optional routing keywords — questions containing these may be directed to this plugin */
  routingKeywords?: string[];
}

export interface RemoteMcpPlugin extends Plugin {
  /** Get the remote MCP configuration */
  getRemoteConfig(): RemoteMcpPluginConfig;
  /** Optional: infer recommended tools from question keywords */
  inferTools?(keywords: string[]): string[];
}

// ---------------------------------------------------------------------------
// Tool pack plugin (standalone tools, no data source)
// ---------------------------------------------------------------------------

export interface ToolPackPlugin extends Plugin {
  /** Register tools onto the MCP server. */
  registerTools(server: McpServer, context: ToolRegistrationContext): void;
}

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

export function isDataSourcePlugin(p: Plugin): p is DataSourcePlugin {
  return p.manifest.types.includes("data-source");
}

export function isMetadataProviderPlugin(
  p: Plugin
): p is MetadataProviderPlugin {
  return p.manifest.types.includes("metadata-provider");
}

export function isRemoteMcpPlugin(p: Plugin): p is RemoteMcpPlugin {
  return p.manifest.types.includes("remote-mcp");
}

export function isToolPackPlugin(p: Plugin): p is ToolPackPlugin {
  return p.manifest.types.includes("tool-pack");
}

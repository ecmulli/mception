import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import {
  CallToolResultSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface McpProxyBaseConfig {
  /** Display name for logging */
  name: string;
  /** Prefix for re-exposed tool names (e.g., "posthog_") */
  toolPrefix: string;
  /** Refresh interval in ms (default: 5 minutes) */
  refreshIntervalMs?: number;
}

export interface CachedTool {
  /** Original tool definition from the remote server */
  original: Tool;
  /** Prefixed name for our server (e.g., "posthog_some_tool") */
  prefixedName: string;
}

// ---------------------------------------------------------------------------
// Base class — shared by RemoteMcpProxy and LocalMcpProxy
// ---------------------------------------------------------------------------

export abstract class McpProxyBase {
  protected client: Client | null = null;
  private cachedTools: CachedTool[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  protected connected = false;

  constructor(protected baseConfig: McpProxyBaseConfig) {}

  get name(): string {
    return this.baseConfig.name;
  }

  get toolPrefix(): string {
    return this.baseConfig.toolPrefix;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /** Subclasses implement transport-specific connection logic. */
  abstract connect(): Promise<void>;

  /**
   * Fetch the latest tool list and update cache.
   * Returns a diff of added/removed tool names (prefixed).
   */
  async refreshTools(): Promise<{ added: string[]; removed: string[] }> {
    if (!this.client) return { added: [], removed: [] };

    const { tools } = await this.client.listTools();

    const oldNames = new Set(this.cachedTools.map((t) => t.prefixedName));

    const newTools: CachedTool[] = tools.map((tool) => ({
      original: tool,
      prefixedName: `${this.baseConfig.toolPrefix}${tool.name}`,
    }));
    const newNames = new Set(newTools.map((t) => t.prefixedName));

    const added = newTools
      .filter((t) => !oldNames.has(t.prefixedName))
      .map((t) => t.prefixedName);
    const removed = this.cachedTools
      .filter((t) => !newNames.has(t.prefixedName))
      .map((t) => t.prefixedName);

    this.cachedTools = newTools;
    return { added, removed };
  }

  /** Get the current cached tool list. */
  getTools(): CachedTool[] {
    return [...this.cachedTools];
  }

  /** Call a tool by its ORIGINAL (unprefixed) name. */
  async callTool(
    originalName: string,
    args: Record<string, unknown> = {}
  ): Promise<CallToolResult> {
    if (!this.client) {
      throw new Error(`${this.baseConfig.name} MCP client not connected.`);
    }

    const result = await this.client.callTool(
      { name: originalName, arguments: args },
      CallToolResultSchema
    );
    return result as CallToolResult;
  }

  /**
   * Start periodic tool refresh.
   * @param onChanged — callback fired when tool list changes.
   */
  startRefreshInterval(
    onChanged?: (added: string[], removed: string[]) => void
  ): void {
    const intervalMs = this.baseConfig.refreshIntervalMs ?? 5 * 60 * 1000;

    this.refreshTimer = setInterval(async () => {
      try {
        const { added, removed } = await this.refreshTools();
        if (added.length > 0 || removed.length > 0) {
          console.error(
            `${this.baseConfig.name} tools changed: +${added.length} added, -${removed.length} removed`
          );
          if (onChanged) {
            onChanged(added, removed);
          }
        }
      } catch (err) {
        console.error(
          `${this.baseConfig.name} tool refresh failed: ${err instanceof Error ? err.message : err}`
        );
      }
    }, intervalMs);
  }

  async close(): Promise<void> {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.connected = false;
    }
  }
}

// ---------------------------------------------------------------------------
// Remote MCP proxy (HTTP/SSE transport)
// ---------------------------------------------------------------------------

export interface RemoteMcpProxyConfig extends McpProxyBaseConfig {
  /** Remote MCP server URL */
  url: string;
  /** Optional auth headers */
  headers?: Record<string, string>;
}

export class RemoteMcpProxy extends McpProxyBase {
  private remoteConfig: RemoteMcpProxyConfig;

  constructor(config: RemoteMcpProxyConfig) {
    super(config);
    this.remoteConfig = config;
  }

  async connect(): Promise<void> {
    const client = new Client(
      {
        name: `mception-${this.remoteConfig.name.toLowerCase()}-proxy`,
        version: "0.1.0",
      },
      { capabilities: {} }
    );

    const requestInit = this.remoteConfig.headers
      ? { headers: this.remoteConfig.headers }
      : undefined;

    // Try Streamable HTTP first, fall back to SSE
    try {
      const transport = new StreamableHTTPClientTransport(
        new URL(this.remoteConfig.url),
        requestInit ? { requestInit } : undefined
      );
      await client.connect(transport);
      console.error(`${this.remoteConfig.name} MCP connected via Streamable HTTP`);
    } catch (httpErr) {
      console.error(
        `${this.remoteConfig.name} Streamable HTTP failed, trying SSE: ${httpErr instanceof Error ? httpErr.message : httpErr}`
      );

      const sseUrl = this.remoteConfig.url.replace(/\/mcp$/, "/sse");
      const sseTransport = new SSEClientTransport(
        new URL(sseUrl),
        requestInit ? { requestInit } : undefined
      );
      await client.connect(sseTransport);
      console.error(`${this.remoteConfig.name} MCP connected via SSE`);
    }

    this.client = client;
    this.connected = true;

    // Initial tool discovery
    await this.refreshTools();
  }
}

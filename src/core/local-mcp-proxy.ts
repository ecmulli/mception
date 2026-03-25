import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { McpProxyBase, type McpProxyBaseConfig } from "./remote-mcp-proxy.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface LocalMcpProxyConfig extends McpProxyBaseConfig {
  /** Command to spawn (e.g., "uvx", "npx", "node") */
  command: string;
  /** Command arguments (e.g., ["klaviyo-mcp-server@latest"]) */
  args?: string[];
  /** Environment variables for the spawned process */
  env?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Local MCP proxy (stdio transport — spawns a child process)
// ---------------------------------------------------------------------------

export class LocalMcpProxy extends McpProxyBase {
  private localConfig: LocalMcpProxyConfig;
  private transport: StdioClientTransport | null = null;

  constructor(config: LocalMcpProxyConfig) {
    super(config);
    this.localConfig = config;
  }

  async connect(): Promise<void> {
    const { command, args, env, name } = this.localConfig;

    const transport = new StdioClientTransport({
      command,
      args: args ?? [],
      env: {
        ...process.env as Record<string, string>,
        ...env,
      },
    });

    const client = new Client(
      {
        name: `mception-${name.toLowerCase()}-proxy`,
        version: "0.1.0",
      },
      { capabilities: {} }
    );

    // Listen for process exit to mark as disconnected
    transport.onerror = (err) => {
      console.error(
        `${name} stdio process error: ${err instanceof Error ? err.message : err}`
      );
    };

    transport.onclose = () => {
      console.error(`${name} stdio process closed`);
      this.connected = false;
    };

    try {
      await client.connect(transport);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Failed to spawn "${command} ${(args ?? []).join(" ")}": ${msg}. ` +
          `Is "${command}" installed and available on PATH?`
      );
    }

    this.client = client;
    this.transport = transport;
    this.connected = true;

    console.error(`${name} MCP connected via stdio (${command} ${(args ?? []).join(" ")})`);

    // Initial tool discovery
    await this.refreshTools();
  }

  async close(): Promise<void> {
    // Close the MCP client (sends close notification)
    await super.close();

    // The StdioClientTransport handles killing the child process
    // when client.close() is called, but clean up our reference
    this.transport = null;
  }
}

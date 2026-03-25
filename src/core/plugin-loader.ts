import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MceptionConfig, PluginConfigEntry } from "./config.js";
import type {
  Plugin,
  PluginContext,
  PluginLogger,
  ToolRegistrationContext,
  MetadataBundle,
  RemoteMcpPluginConfig,
} from "./plugin-types.js";
import {
  isDataSourcePlugin,
  isMetadataProviderPlugin,
  isRemoteMcpPlugin,
  isToolPackPlugin,
} from "./plugin-types.js";
import type { DataSourcePlugin } from "./plugin-types.js";
import { RemoteMcpProxy, type McpProxyBase } from "./remote-mcp-proxy.js";
import { LocalMcpProxy } from "./local-mcp-proxy.js";
import {
  registerRemoteProxyTools,
  handleToolRefresh,
  type ToolRegistration,
} from "./remote-proxy-tools.js";
import type { LearningStore } from "./learning/store.js";
import type { ContextLoader } from "./context-loader.js";
import type { RoutingHint } from "./types.js";

// ---------------------------------------------------------------------------
// Built-in plugin registry
// ---------------------------------------------------------------------------

const BUILTIN_PLUGINS: Record<string, () => Promise<{ default: unknown }>> = {
  "@mception/yaml-context": () =>
    import("../plugins/yaml-context/index.js"),
};

// ---------------------------------------------------------------------------
// Loaded plugin wrapper
// ---------------------------------------------------------------------------

export interface LoadedPlugin {
  entry: PluginConfigEntry;
  plugin: Plugin;
  initialized: boolean;
}

export interface LoadedRemoteMcp {
  entry: PluginConfigEntry;
  proxy: McpProxyBase;
  registrations: ToolRegistration[];
}

// ---------------------------------------------------------------------------
// Plugin loader
// ---------------------------------------------------------------------------

export class PluginLoader {
  private plugins: LoadedPlugin[] = [];
  private inlineRemoteMcps: LoadedRemoteMcp[] = [];

  constructor(
    private config: MceptionConfig,
    private learningStore: LearningStore | null
  ) {}

  /**
   * Load and initialize all plugins from config.
   * Package plugins are loaded via dynamic import.
   * Inline remote-mcp entries are handled separately via RemoteMcpProxy.
   */
  async loadAll(): Promise<void> {
    for (const entry of this.config.plugins) {
      if (entry.type === "remote-mcp" && !entry.package) {
        // Inline remote MCP — no npm package, just config
        await this.loadInlineRemoteMcp(entry);
      } else if (entry.package) {
        // npm package or local path
        await this.loadPackagePlugin(entry);
      } else {
        console.error(
          `Warning: Plugin entry has neither 'package' nor 'type: remote-mcp' — skipping: ${JSON.stringify(entry)}`
        );
      }
    }
  }

  /**
   * Register all plugin tools onto the MCP server.
   */
  registerTools(server: McpServer, context: ToolRegistrationContext): void {
    for (const loaded of this.plugins) {
      if (!loaded.initialized) continue;

      const { plugin } = loaded;

      if (isDataSourcePlugin(plugin)) {
        plugin.registerTools(server, context);
        console.error(
          `Data source plugin "${plugin.manifest.name}" tools registered.`
        );
      }

      if (isToolPackPlugin(plugin)) {
        plugin.registerTools(server, context);
        console.error(
          `Tool pack plugin "${plugin.manifest.name}" tools registered.`
        );
      }
    }

    // Register inline remote MCP proxy tools
    for (const remote of this.inlineRemoteMcps) {
      const registrations = registerRemoteProxyTools(server, remote.proxy);
      remote.registrations = registrations;
    }
  }

  /**
   * Collect metadata from all metadata provider plugins.
   */
  async collectMetadata(): Promise<MetadataBundle> {
    const combined: MetadataBundle = {
      datasets: [],
      glossary: [],
      routingHints: [],
      examples: [],
    };

    for (const loaded of this.plugins) {
      if (!loaded.initialized) continue;
      if (!isMetadataProviderPlugin(loaded.plugin)) continue;

      try {
        const bundle = await loaded.plugin.loadMetadata();
        combined.datasets.push(...bundle.datasets);
        combined.glossary.push(...bundle.glossary);
        combined.routingHints.push(...bundle.routingHints);
        combined.examples.push(...bundle.examples);
        console.error(
          `Metadata from "${loaded.plugin.manifest.name}": ${bundle.datasets.length} datasets, ${bundle.glossary.length} glossary, ${bundle.routingHints.length} hints, ${bundle.examples.length} examples`
        );
      } catch (err) {
        console.error(
          `Metadata load failed for "${loaded.plugin.manifest.name}": ${err instanceof Error ? err.message : err}`
        );
      }
    }

    return combined;
  }

  /**
   * Get all loaded data source plugins.
   */
  getDataSources(): DataSourcePlugin[] {
    return this.plugins
      .filter((l) => l.initialized && isDataSourcePlugin(l.plugin))
      .map((l) => l.plugin as DataSourcePlugin);
  }

  /**
   * Get a data source by its sourceId.
   */
  getDataSource(sourceId: string): DataSourcePlugin | undefined {
    return this.getDataSources().find((ds) => ds.sourceId === sourceId);
  }

  /**
   * Get all remote MCP proxy configs (from both inline and plugin-based).
   */
  getRemoteMcpConfigs(): RemoteMcpPluginConfig[] {
    const configs: RemoteMcpPluginConfig[] = [];

    // From inline remote MCPs (HTTP only — stdio proxies don't have a URL)
    for (const remote of this.inlineRemoteMcps) {
      if (remote.entry.url) {
        configs.push({
          url: remote.entry.url,
          toolPrefix: remote.entry.toolPrefix!,
          headers: remote.entry.headers,
          refreshIntervalMs: remote.entry.refreshIntervalMs,
          routingKeywords: remote.entry.routingKeywords,
        });
      }
    }

    // From plugin-based remote MCPs
    for (const loaded of this.plugins) {
      if (loaded.initialized && isRemoteMcpPlugin(loaded.plugin)) {
        configs.push(loaded.plugin.getRemoteConfig());
      }
    }

    return configs;
  }

  /**
   * Start periodic tool refresh for all remote MCP proxies.
   * Returns cleanup function.
   */
  startRemoteMcpRefresh(server: McpServer): () => void {
    for (const remote of this.inlineRemoteMcps) {
      remote.proxy.startRefreshInterval((added, removed) => {
        remote.registrations = handleToolRefresh(
          server,
          remote.proxy,
          remote.registrations,
          added,
          removed
        );
      });
    }

    return () => {
      // Cleanup is handled by shutdown()
    };
  }

  /**
   * Gracefully shut down all plugins and proxies.
   */
  async shutdown(): Promise<void> {
    // Shut down package plugins
    for (const loaded of this.plugins) {
      if (loaded.initialized) {
        try {
          await loaded.plugin.shutdown();
        } catch (err) {
          console.error(
            `Plugin "${loaded.plugin.manifest.name}" shutdown error: ${err instanceof Error ? err.message : err}`
          );
        }
      }
    }

    // Shut down inline remote MCPs
    for (const remote of this.inlineRemoteMcps) {
      try {
        await remote.proxy.close();
      } catch (err) {
        console.error(
          `Remote MCP "${remote.entry.name}" shutdown error: ${err instanceof Error ? err.message : err}`
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // Private: load a package-based plugin
  // -------------------------------------------------------------------------

  private async loadPackagePlugin(entry: PluginConfigEntry): Promise<void> {
    const pkgName = entry.package!;
    console.error(`Loading plugin: ${pkgName}`);

    try {
      // Check built-in registry first, then fall back to dynamic import
      const mod = BUILTIN_PLUGINS[pkgName]
        ? await BUILTIN_PLUGINS[pkgName]()
        : await import(pkgName);

      // Plugin must export a default function or class
      const factory = mod.default ?? mod.createPlugin;
      if (typeof factory !== "function") {
        throw new Error(
          `Plugin "${pkgName}" does not export a default function or createPlugin factory.`
        );
      }

      const plugin: Plugin = typeof factory.prototype === "object"
        ? new factory()
        : factory();

      // Validate manifest
      if (!plugin.manifest || !plugin.manifest.name) {
        throw new Error(
          `Plugin "${pkgName}" has an invalid manifest (missing name).`
        );
      }

      // Resolve config values
      const resolvedConfig = this.resolvePluginConfig(entry, plugin);

      // Create plugin context
      const context: PluginContext = {
        config: resolvedConfig,
        logger: this.createLogger(plugin.manifest.name),
        learningStore: this.learningStore,
        dataDir: path.resolve(
          this.config.learning.storagePath,
          "..",
          "plugins",
          plugin.manifest.name.replace(/[^a-zA-Z0-9-]/g, "_")
        ),
      };

      // Ensure data dir exists
      fs.mkdirSync(context.dataDir, { recursive: true });

      // Initialize
      await plugin.initialize(context);

      this.plugins.push({ entry, plugin, initialized: true });
      console.error(
        `Plugin "${plugin.manifest.name}" v${plugin.manifest.version} initialized (types: ${plugin.manifest.types.join(", ")})`
      );
    } catch (err) {
      console.error(
        `Failed to load plugin "${pkgName}": ${err instanceof Error ? err.message : err}`
      );
      console.error(`Plugin "${pkgName}" will NOT be available this session.`);
    }
  }

  // -------------------------------------------------------------------------
  // Private: load an inline remote MCP
  // -------------------------------------------------------------------------

  /**
   * Get routing hints from all inline remote/local MCP proxies.
   * Each proxy with routingKeywords in its config contributes hints.
   */
  getProxyRoutingHints(): RoutingHint[] {
    const hints: RoutingHint[] = [];

    for (const remote of this.inlineRemoteMcps) {
      const keywords = remote.entry.routingKeywords;
      if (!keywords || keywords.length === 0) continue;

      const toolNames = remote.proxy
        .getTools()
        .map((t) => t.prefixedName);

      hints.push({
        keywords,
        recommendedDatasets: [],
        recommendedTools: toolNames,
        notes: `Proxied MCP: ${remote.entry.name || "unnamed"}`,
        source: remote.entry.name || remote.proxy.name,
      });
    }

    return hints;
  }

  private async loadInlineRemoteMcp(
    entry: PluginConfigEntry
  ): Promise<void> {
    const name = entry.name || "unnamed-remote-mcp";
    const transport = entry.transport || "http";
    const toolPrefix = entry.toolPrefix || "";

    let proxy: McpProxyBase;

    if (transport === "stdio") {
      // Local stdio MCP — spawn a child process
      if (!entry.command) {
        console.error(
          `Warning: Inline stdio MCP "${name}" has no command — skipping.`
        );
        return;
      }

      console.error(
        `Spawning local MCP: ${name} (${entry.command} ${(entry.args ?? []).join(" ")})`
      );

      proxy = new LocalMcpProxy({
        name,
        command: entry.command,
        args: entry.args,
        env: entry.env,
        toolPrefix,
        refreshIntervalMs: entry.refreshIntervalMs,
      });
    } else {
      // Remote HTTP/SSE MCP
      if (!entry.url) {
        console.error(
          `Warning: Inline remote MCP "${name}" has no URL — skipping.`
        );
        return;
      }

      console.error(`Connecting to remote MCP: ${name} (${entry.url})`);

      proxy = new RemoteMcpProxy({
        name,
        url: entry.url,
        headers: entry.headers,
        toolPrefix,
        refreshIntervalMs: entry.refreshIntervalMs,
      });
    }

    try {
      await proxy.connect();
      const tools = proxy.getTools();
      console.error(
        `MCP "${name}" connected — discovered ${tools.length} tool(s): ${tools.map((t) => t.prefixedName).join(", ") || "(none)"}`
      );
      this.inlineRemoteMcps.push({ entry, proxy, registrations: [] });
    } catch (err) {
      console.error(
        `MCP "${name}" connection failed: ${err instanceof Error ? err.message : err}`
      );
      console.error(
        `MCP "${name}" tools will NOT be available this session.`
      );
    }
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private resolvePluginConfig(
    entry: PluginConfigEntry,
    plugin: Plugin
  ): Record<string, string | number | boolean> {
    const resolved: Record<string, string | number | boolean> = {};

    for (const field of plugin.manifest.configSchema) {
      // Check explicit config in YAML
      const yamlValue = entry.config?.[field.key];
      // Check env var override
      const envValue = field.envVar ? process.env[field.envVar] : undefined;

      let value: string | number | boolean | undefined;

      if (envValue !== undefined) {
        value = this.coerceValue(envValue, field.type);
      } else if (yamlValue !== undefined) {
        value = yamlValue as string | number | boolean;
      } else if (field.default !== undefined) {
        value = field.default;
      }

      if (value === undefined && field.required) {
        throw new Error(
          `Plugin "${plugin.manifest.name}" requires config "${field.key}" (env: ${field.envVar || "N/A"}) but no value was provided.`
        );
      }

      if (value !== undefined) {
        resolved[field.key] = value;
      }
    }

    return resolved;
  }

  private coerceValue(
    raw: string,
    type: string
  ): string | number | boolean {
    switch (type) {
      case "number":
        return parseFloat(raw);
      case "boolean":
        return raw !== "false" && raw !== "0";
      default:
        return raw;
    }
  }

  private createLogger(pluginName: string): PluginLogger {
    const prefix = `[${pluginName}]`;
    return {
      info: (msg) => console.error(`${prefix} ${msg}`),
      warn: (msg) => console.error(`${prefix} WARN: ${msg}`),
      error: (msg) => console.error(`${prefix} ERROR: ${msg}`),
    };
  }
}

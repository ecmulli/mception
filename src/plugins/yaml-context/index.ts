import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  Plugin,
  PluginManifest,
  PluginContext,
  ToolRegistrationContext,
  MetadataBundle,
  MetadataProviderPlugin,
} from "../../core/plugin-types.js";
import type { ToolPackPlugin } from "../../core/plugin-types.js";
import type { GlossaryEntry, RoutingHint, ExampleQuery } from "../../core/types.js";
import { readYamlArray } from "./yaml-io.js";
import { seedContextFiles } from "./seed.js";
import { registerYamlContextTools } from "./tools.js";
import path from "node:path";

// ---------------------------------------------------------------------------
// yaml-context plugin
// ---------------------------------------------------------------------------

export class YamlContextPlugin implements MetadataProviderPlugin, ToolPackPlugin {
  manifest: PluginManifest = {
    name: "@mception/yaml-context",
    version: "0.1.0",
    description:
      "Read and write glossary, routing hints, and examples from YAML files. " +
      "Enables self-learning: Claude can grow the knowledge base during conversations.",
    types: ["metadata-provider", "tool-pack"],
    configSchema: [
      {
        key: "contextDir",
        envVar: "CONTEXT_DIR",
        description: "Directory for YAML context files",
        required: false,
        default: "./context",
        type: "path",
      },
    ],
  };

  private contextDir = "./context";

  async initialize(ctx: PluginContext): Promise<void> {
    this.contextDir = (ctx.config.contextDir as string) || "./context";
    ctx.logger.info(`Context directory: ${this.contextDir}`);

    // Seed empty files on first boot
    seedContextFiles(this.contextDir);
  }

  async loadMetadata(): Promise<MetadataBundle> {
    const glossary = readYamlArray<GlossaryEntry>(
      path.join(this.contextDir, "glossary.yml"),
      "terms"
    );
    const routingHints = readYamlArray<RoutingHint>(
      path.join(this.contextDir, "routing-hints.yml"),
      "hints"
    );
    const examples = readYamlArray<ExampleQuery>(
      path.join(this.contextDir, "examples.yml"),
      "examples"
    );

    console.error(
      `yaml-context loaded: ${glossary.length} glossary terms, ${routingHints.length} routing hints, ${examples.length} examples`
    );

    return {
      datasets: [],
      glossary,
      routingHints,
      examples,
    };
  }

  registerTools(server: McpServer, ctx: ToolRegistrationContext): void {
    registerYamlContextTools(server, ctx.contextLoader, this.contextDir);
    console.error("yaml-context tools registered: add_glossary_term, add_routing_hint, add_example, clean_context, show_context");
  }

  async shutdown(): Promise<void> {
    // No cleanup needed
  }
}

// Default export for plugin loader
export default function createPlugin(): YamlContextPlugin {
  return new YamlContextPlugin();
}

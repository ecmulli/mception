import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MceptionConfig } from "./config.js";
import { PluginLoader } from "./plugin-loader.js";
import { ContextLoader } from "./context-loader.js";
import { LearningStore } from "./learning/store.js";
import { registerRouteQuestionTool } from "./tools/route-question.js";
import { registerListDatasetsTool } from "./tools/list-datasets.js";
import { registerDescribeDatasetTool } from "./tools/describe-dataset.js";
import { registerGetGlossaryTool } from "./tools/get-glossary.js";
import { registerSubmitFeedbackTool } from "./tools/submit-feedback.js";
import { registerRecallLearningsTool } from "./tools/recall-learnings.js";

// ---------------------------------------------------------------------------
// Shared resources
// ---------------------------------------------------------------------------

export interface SharedResources {
  config: MceptionConfig;
  context: ContextLoader;
  pluginLoader: PluginLoader;
  learningStore: LearningStore | null;
  cleanup: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Initialize resources
// ---------------------------------------------------------------------------

export async function initResources(
  config: MceptionConfig
): Promise<SharedResources> {
  // 1. Initialize learning store (optional — enabled by default)
  let learningStore: LearningStore | null = null;
  if (config.learning.enabled) {
    try {
      learningStore = new LearningStore({
        enabled: true,
        storagePath: config.learning.storagePath,
        maxEntriesInMemory: 1000,
        feedbackLogFile: "feedback.jsonl",
        learningsFile: "learnings.jsonl",
      });
      await learningStore.initialize();
    } catch (err) {
      console.error(
        `Learning store initialization failed: ${err instanceof Error ? err.message : err}. ` +
          `Learning features will be disabled.`
      );
      learningStore = null;
    }
  } else {
    console.error("Learning disabled — learning features will not be available.");
  }

  // 2. Load and initialize all plugins
  const pluginLoader = new PluginLoader(config, learningStore);
  await pluginLoader.loadAll();

  // 3. Build context from metadata providers + proxy routing hints
  const context = new ContextLoader();
  const metadata = await pluginLoader.collectMetadata();
  context.addMetadata(metadata);

  // Inject routing hints from inline remote/local MCP proxies
  const proxyHints = pluginLoader.getProxyRoutingHints();
  if (proxyHints.length > 0) {
    context.addMetadata({
      datasets: [],
      glossary: [],
      routingHints: proxyHints,
      examples: [],
    });
    console.error(
      `Proxy routing hints injected: ${proxyHints.map((h) => h.source).join(", ")}`
    );
  }

  if (learningStore) {
    context.setLearningStore(learningStore);
  }

  console.error(
    `Context loaded: ${context.listDatasets().length} datasets, ` +
      `${context.getGlossary().length} glossary terms, ` +
      `${context.getExamples().length} examples`
  );

  // 4. Cleanup function
  const cleanup = async () => {
    await pluginLoader.shutdown();
  };

  return { config, context, pluginLoader, learningStore, cleanup };
}

// ---------------------------------------------------------------------------
// Create MCP server
// ---------------------------------------------------------------------------

export function createMcpServer(resources: SharedResources): McpServer {
  const server = new McpServer({
    name: resources.config.name,
    version: "0.1.0",
  });

  const toolCtx = {
    learningStore: resources.learningStore,
    contextLoader: resources.context,
  };

  // Register framework-level tools
  const dataSources = resources.pluginLoader.getDataSources();
  const proxyHints = resources.pluginLoader.getProxyRoutingHints();
  const proxySourceNames = proxyHints
    .map((h) => h.source)
    .filter((s): s is string => !!s);
  const allProxiedToolNames = proxyHints.flatMap((h) => h.recommendedTools ?? []);

  registerRouteQuestionTool(server, resources.context, dataSources, proxySourceNames, allProxiedToolNames);
  registerListDatasetsTool(server, resources.context);
  registerDescribeDatasetTool(server, resources.context, dataSources);
  registerGetGlossaryTool(server, resources.context);

  if (resources.learningStore) {
    registerSubmitFeedbackTool(
      server,
      resources.learningStore,
      resources.context
    );
    registerRecallLearningsTool(server, resources.learningStore);
  }

  // Register plugin-provided tools
  resources.pluginLoader.registerTools(server, toolCtx);

  return server;
}

// ---------------------------------------------------------------------------
// Convenience: create server with resources (for stdio)
// ---------------------------------------------------------------------------

export async function createMceptionServer(config: MceptionConfig): Promise<{
  server: McpServer;
  resources: SharedResources;
  cleanup: () => Promise<void>;
}> {
  const resources = await initResources(config);
  const server = createMcpServer(resources);
  return { server, resources, cleanup: resources.cleanup };
}

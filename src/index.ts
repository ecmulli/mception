#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./core/config.js";
import { createMceptionServer } from "./core/server.js";

async function main() {
  const config = loadConfig();

  const { server, resources, cleanup } = await createMceptionServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // IMPORTANT: Never use console.log in stdio mode — it corrupts JSON-RPC
  console.error(`${config.name} server started (stdio transport)`);

  // Wire remote MCP auto-refresh for the persistent stdio server
  resources.pluginLoader.startRemoteMcpRefresh(server);

  const shutdown = async () => {
    await cleanup();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal error starting server:", err);
  process.exit(1);
});

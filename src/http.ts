import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./core/config.js";
import { initResources, createMcpServer } from "./core/server.js";

async function main() {
  const config = loadConfig();

  // Initialize shared resources once
  const resources = await initResources(config);

  // Start remote MCP auto-refresh
  resources.pluginLoader.startRemoteMcpRefresh(
    // We pass a temporary server just to track — HTTP mode creates fresh servers per request
    // but auto-refresh still keeps the proxy cache current
    createMcpServer(resources)
  );

  const app = express();
  app.use(express.json());

  // Health check endpoint
  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      server: config.name,
      version: "0.1.0",
    });
  });

  // MCP endpoint — Streamable HTTP transport (stateless: fresh server per request)
  app.post("/mcp", async (req, res) => {
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless
      });
      const server = createMcpServer(resources);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  // Reject non-POST on /mcp
  app.get("/mcp", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST for MCP requests.",
      },
      id: null,
    });
  });

  app.listen(config.http.port, () => {
    console.log(
      `${config.name} HTTP server listening on port ${config.http.port}`
    );
  });

  const shutdown = async () => {
    await resources.cleanup();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal error starting HTTP server:", err);
  process.exit(1);
});

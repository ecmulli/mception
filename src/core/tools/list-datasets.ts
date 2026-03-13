import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextLoader } from "../context-loader.js";

export function registerListDatasetsTool(
  server: McpServer,
  context: ContextLoader
): void {
  server.registerTool(
    "list_datasets",
    {
      title: "List Datasets",
      description:
        "List all available datasets with their descriptions and tags. Call this FIRST to discover what data is available before writing any queries.",
      inputSchema: {
        tag: z
          .string()
          .optional()
          .describe("Filter by tag"),
        search: z
          .string()
          .optional()
          .describe(
            "Search term to filter dataset names and descriptions"
          ),
      },
    },
    async ({ tag, search }) => {
      let datasets = context.listDatasets();

      if (tag) {
        datasets = datasets.filter((d) => d.tags.includes(tag));
      }
      if (search) {
        const q = search.toLowerCase();
        datasets = datasets.filter(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            d.description.toLowerCase().includes(q)
        );
      }

      if (datasets.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No datasets found matching your criteria. Try without filters to see all available datasets.",
            },
          ],
        };
      }

      const lines = datasets.map((d) => {
        let entry = `**${d.name}**`;
        if (d.tags.length > 0) entry += ` [${d.tags.join(", ")}]`;
        entry += `\n  ${d.description}`;
        if (d.keyFields.length > 0) {
          entry += `\n  Key fields: ${d.keyFields.join(", ")}`;
        }
        if (d.commonUseCases.length > 0) {
          entry += `\n  Use cases: ${d.commonUseCases.join("; ")}`;
        }
        return entry;
      });

      const text = `Found ${datasets.length} dataset(s):\n\n${lines.join("\n\n")}`;

      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );
}

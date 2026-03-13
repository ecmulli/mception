import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextLoader } from "../context-loader.js";

export function registerGetGlossaryTool(
  server: McpServer,
  context: ContextLoader
): void {
  server.registerTool(
    "get_glossary",
    {
      title: "Get Glossary",
      description:
        "Look up business term definitions for the data domain. Use this when you encounter unfamiliar terms in dataset schemas or user questions.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe(
            "Optional search term to filter glossary entries"
          ),
      },
    },
    async ({ query }) => {
      const entries = context.getGlossary(query);

      if (entries.length === 0) {
        const text = query
          ? `No glossary entries found for "${query}".`
          : "Glossary is empty. No business terms have been defined yet.";
        return {
          content: [{ type: "text" as const, text }],
        };
      }

      const lines = entries.map((e) => {
        let entry = `**${e.term}**: ${e.definition}`;
        if (e.aliases.length > 0) {
          entry += `\n  _Aliases: ${e.aliases.join(", ")}_`;
        }
        if (e.relatedModels.length > 0) {
          entry += `\n  _Related datasets: ${e.relatedModels.join(", ")}_`;
        }
        return entry;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `**Glossary** (${entries.length} term${entries.length === 1 ? "" : "s"}):\n\n${lines.join("\n\n")}`,
          },
        ],
      };
    }
  );
}

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextLoader } from "../context-loader.js";
import type { DataSourcePlugin } from "../plugin-types.js";

/**
 * Register the describe_dataset tool.
 * Accepts an array of data source plugins to attempt live schema enrichment.
 */
export function registerDescribeDatasetTool(
  server: McpServer,
  context: ContextLoader,
  dataSources: DataSourcePlugin[]
): void {
  server.registerTool(
    "describe_dataset",
    {
      title: "Describe Dataset",
      description:
        "Get detailed schema, column definitions, relationships, and query tips for a specific dataset. Call this after list_datasets to understand a dataset before writing queries.",
      inputSchema: {
        dataset: z
          .string()
          .describe(
            'The dataset name from list_datasets (e.g., "fct_transcoding_events")'
          ),
      },
    },
    async ({ dataset }) => {
      const detail = context.describeDataset(dataset);
      if (!detail) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Dataset "${dataset}" not found. Use list_datasets to see available datasets.`,
            },
          ],
          isError: true,
        };
      }

      const sections: string[] = [];

      // Header
      sections.push(`# ${detail.name}`);
      sections.push(detail.description);
      if (detail.materializedAs) {
        sections.push(`_Materialized as: ${detail.materializedAs}_`);
      }
      if (detail.tags.length > 0) {
        sections.push(`_Tags: ${detail.tags.join(", ")}_`);
      }

      // Try to enrich with live types from any data source plugin
      let liveTypes: Map<string, string> | undefined;
      for (const ds of dataSources) {
        if (ds.describeEntity) {
          try {
            const schema = await ds.describeEntity(detail.name);
            liveTypes = new Map(schema.columns.map((c) => [c.name, c.type]));
            break; // Use the first source that succeeds
          } catch {
            // This source doesn't have this table — try next
          }
        }
      }

      // Columns table
      sections.push("\n## Columns\n");
      sections.push("| Column | Type | Description |");
      sections.push("|--------|------|-------------|");
      for (const col of detail.columns) {
        const type =
          liveTypes?.get(col.name) || col.dataType || "—";
        const fk = col.isForeignKey && col.foreignKeyTarget
          ? ` → ${col.foreignKeyTarget.model}.${col.foreignKeyTarget.field}`
          : "";
        const desc = col.description
          ? `${col.description}${fk}`
          : fk || "—";
        sections.push(`| ${col.name} | ${type} | ${desc} |`);
      }

      // Relationships
      if (detail.relationships.length > 0) {
        sections.push("\n## Relationships\n");
        for (const r of detail.relationships) {
          sections.push(
            `- \`${detail.name}.${r.fromColumn}\` → \`${r.toModel}.${r.toColumn}\``
          );
        }
      }

      // Query tips
      if (detail.queryTips.length > 0) {
        sections.push("\n## Query Tips\n");
        for (const tip of detail.queryTips) {
          sections.push(`- ${tip}`);
        }
      }

      // Example queries
      if (detail.exampleQueries.length > 0) {
        sections.push("\n## Example Queries\n");
        for (const ex of detail.exampleQueries) {
          sections.push(`**Q:** ${ex.question}`);
          sections.push("```sql");
          sections.push(ex.sql);
          sections.push("```");
          if (ex.notes) sections.push(`_${ex.notes}_`);
          sections.push("");
        }
      }

      // Known limitations
      if (detail.knownLimitations.length > 0) {
        sections.push("\n## Known Limitations\n");
        sections.push(
          "These are known gaps or caveats in this dataset. " +
            "If your question touches on any of these, flag it to the user:"
        );
        for (const lim of detail.knownLimitations) {
          sections.push(`- ${lim}`);
        }
      }

      // Learned tips from past interactions
      const corrections = context.getCorrections(dataset);
      if (corrections.length > 0) {
        sections.push("\n## Learned Tips (from past interactions)\n");
        for (const tip of corrections) {
          sections.push(`- ${tip}`);
        }
      }

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }],
      };
    }
  );
}

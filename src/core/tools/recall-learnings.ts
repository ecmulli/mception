import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { LearningStore } from "../learning/store.js";

export function registerRecallLearningsTool(
  server: McpServer,
  store: LearningStore
): void {
  server.registerTool(
    "recall_learnings",
    {
      title: "Recall Learnings",
      description:
        "Search past feedback and learnings to find what worked for similar questions before. " +
        "Call this BEFORE writing a query if you've seen a similar question fail in the past, " +
        "or to check if there are known patterns, corrections, or gotchas for a dataset or topic. " +
        "Returns relevant past interactions and distilled learnings.",
      inputSchema: {
        query: z
          .string()
          .describe(
            "Search query — a keyword, dataset name, question topic, or error pattern"
          ),
        include_feedback: z
          .boolean()
          .optional()
          .describe(
            "Include raw feedback entries in addition to distilled learnings (default: true)"
          ),
        limit: z
          .number()
          .optional()
          .describe("Max results per category (default: 5)"),
      },
    },
    async ({ query, include_feedback, limit }) => {
      const maxResults = Math.min(limit ?? 5, 20);
      const sections: string[] = [];

      const learnings = store.searchLearnings(query, maxResults);
      if (learnings.length > 0) {
        sections.push("## Relevant Learnings\n");
        for (const l of learnings) {
          sections.push(
            `**${l.category}** (confidence: ${(l.confidence * 100).toFixed(0)}%)`
          );
          sections.push(l.description);
          if (l.pattern?.recommendedApproach) {
            sections.push(
              `_Recommended approach:_ ${l.pattern.recommendedApproach}`
            );
          }
          if (l.pattern?.exampleSql) {
            sections.push("```sql");
            sections.push(l.pattern.exampleSql);
            sections.push("```");
          }
          sections.push("");
        }
      }

      if (include_feedback !== false) {
        const feedback = store.searchFeedback(query, maxResults);
        if (feedback.length > 0) {
          sections.push("## Past Feedback\n");
          for (const f of feedback) {
            const icon =
              f.rating === "positive"
                ? "[+]"
                : f.rating === "negative"
                  ? "[-]"
                  : "[~]";
            sections.push(`${icon} **Q:** ${f.originalQuestion}`);
            if (f.sqlExecuted) {
              sections.push(
                `  SQL: \`${f.sqlExecuted.slice(0, 200)}\``
              );
            }
            if (f.correctedSql) {
              sections.push(
                `  Correction: \`${f.correctedSql.slice(0, 200)}\``
              );
            }
            if (f.errorMessage) {
              sections.push(
                `  Error: ${f.errorMessage.slice(0, 150)}`
              );
            }
            if (f.notes) {
              sections.push(`  Notes: ${f.notes}`);
            }
            sections.push("");
          }
        }
      }

      if (sections.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No learnings or feedback found matching "${query}". This is a new topic — proceed normally and submit feedback afterward.`,
            },
          ],
        };
      }

      const stats = store.getStats();
      sections.push(
        `---\n_Learning store: ${stats.totalFeedback} feedback entries, ${stats.totalLearnings} learnings._`
      );

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }],
      };
    }
  );
}

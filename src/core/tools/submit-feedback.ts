import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { LearningStore } from "../learning/store.js";
import { LearningDistiller } from "../learning/distiller.js";
import type { ContextLoader } from "../context-loader.js";

/** Extract searchable tags from the question and domain keywords. */
function extractTags(
  question: string,
  domainKeywords: string[],
  dataset?: string,
  tool?: string
): string[] {
  const tags: string[] = [];
  if (dataset) tags.push(dataset);
  if (tool) tags.push(tool);

  const q = question.toLowerCase();
  for (const kw of domainKeywords) {
    if (q.includes(kw)) tags.push(kw);
  }

  return [...new Set(tags)];
}

/** Distillation interval — run every N feedback submissions. */
const DISTILL_EVERY = 5;

export function registerSubmitFeedbackTool(
  server: McpServer,
  store: LearningStore,
  context: ContextLoader
): void {
  server.registerTool(
    "submit_feedback",
    {
      title: "Submit Feedback",
      description:
        "MANDATORY: Call this tool whenever the user corrects, redirects, or critiques your behavior. " +
        "This includes: (1) The user says a result was wrong or unhelpful, " +
        "(2) The user corrects your approach ('don't assume', 'ask me first', 'wrong business'), " +
        "(3) A query failed and you had to retry, " +
        "(4) The user corrects your interpretation of data, " +
        "(5) The routing sent you to the wrong data source. " +
        "Call this BEFORE responding to the user's correction — persist the lesson first. " +
        "This feedback directly improves future responses for ALL users. " +
        "Always include the original question and which tool was used.",
      inputSchema: {
        tool_used: z
          .string()
          .describe("Which tool the feedback is about"),
        original_question: z
          .string()
          .describe("The user's original natural language question"),
        rating: z
          .enum(["positive", "negative", "correction"])
          .describe(
            "positive = user confirmed result was good, " +
              "negative = result was wrong or unhelpful, " +
              "correction = user provided corrected SQL/answer"
          ),
        sql_executed: z
          .string()
          .optional()
          .describe("The SQL query that was executed (for query tool feedback)"),
        dataset_used: z
          .string()
          .optional()
          .describe("The dataset that was queried"),
        route_chosen: z
          .string()
          .optional()
          .describe("The data source that was chosen"),
        corrected_sql: z
          .string()
          .optional()
          .describe("If the user provided a corrected SQL query"),
        corrected_answer: z
          .string()
          .optional()
          .describe("If the user provided a corrected interpretation"),
        error_message: z
          .string()
          .optional()
          .describe("The error message if the query failed"),
        notes: z
          .string()
          .optional()
          .describe("Any additional context about what went wrong or right"),
      },
    },
    async ({
      tool_used,
      original_question,
      rating,
      sql_executed,
      dataset_used,
      route_chosen,
      corrected_sql,
      corrected_answer,
      error_message,
      notes,
    }) => {
      try {
        // Derive domain keywords from loaded context
        const domainKeywords = context.getDomainKeywords();
        const tags = extractTags(
          original_question,
          domainKeywords,
          dataset_used,
          tool_used
        );

        const id = store.appendFeedback({
          toolUsed: tool_used,
          originalQuestion: original_question,
          rating,
          sqlExecuted: sql_executed,
          datasetUsed: dataset_used,
          routeChosen: route_chosen,
          correctedSql: corrected_sql,
          correctedAnswer: corrected_answer,
          errorMessage: error_message,
          notes,
          tags,
        });

        const stats = store.getStats();
        const parts: string[] = [
          `Feedback recorded (ID: ${id}). ` +
            `Total: ${stats.totalFeedback} entries, ` +
            `${(stats.positiveRate * 100).toFixed(0)}% positive.`,
        ];

        // Trigger distillation every N submissions
        if (stats.totalFeedback % DISTILL_EVERY === 0) {
          try {
            const distiller = new LearningDistiller(store);
            const learnings = distiller.distill();
            if (learnings.length > 0) {
              parts.push(
                `Distilled ${learnings.length} new learning(s).`
              );
            }
          } catch (err) {
            console.error(
              `Distillation failed: ${err instanceof Error ? err.message : err}`
            );
          }
        }

        return {
          content: [
            {
              type: "text" as const,
              text: parts.join(" "),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Failed to record feedback: ${err instanceof Error ? err.message : String(err)}. This does not affect data query functionality.`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}

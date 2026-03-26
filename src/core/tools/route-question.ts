import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextLoader } from "../context-loader.js";
import type { RoutingHint, RouteResult, DataSource } from "../types.js";
import type { DataSourcePlugin } from "../plugin-types.js";

interface ScoredHint {
  hint: RoutingHint;
  matchCount: number;
  matchedKeywords: string[];
  source: DataSource;
}

/**
 * Core routing logic — exported for testing.
 */
export function routeQuestion(
  question: string,
  hints: RoutingHint[],
  availableSources: string[],
  defaultSource?: string
): RouteResult {
  const q = question.toLowerCase();
  const fallbackSource = defaultSource || availableSources[0] || "unknown";

  if (!q.trim()) {
    return {
      source: fallbackSource,
      confidence: "low",
      reasoning:
        "Empty question. Use list_datasets to explore available data.",
      recommendedDatasets: [],
      recommendedTools: [],
      matchedHints: [],
    };
  }

  // Phase 1: Score each hint by keyword matches
  const scored: ScoredHint[] = hints.map((hint) => {
    const matchedKeywords = hint.keywords.filter((kw) =>
      q.includes(kw.toLowerCase())
    );
    return {
      hint,
      matchCount: matchedKeywords.length,
      matchedKeywords,
      source: hint.source || fallbackSource,
    };
  });

  // Filter to hints that matched at least one keyword, sort by match count
  const matched = scored
    .filter((s) => s.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount);

  // Phase 2: Determine source
  if (matched.length === 0) {
    return {
      source: fallbackSource,
      confidence: "low",
      reasoning:
        "No specific routing hints matched. Use list_datasets to explore available data.",
      recommendedDatasets: [],
      recommendedTools: [],
      matchedHints: [],
    };
  }

  // Check which sources are represented
  const sourceSet = new Set(matched.map((m) => m.source));

  if (sourceSet.size === 1) {
    return buildSingleSourceResult(matched);
  }

  // Multiple sources matched — ambiguous
  return buildAmbiguousResult(matched);
}

function buildSingleSourceResult(matched: ScoredHint[]): RouteResult {
  const source = matched[0].source;
  const allDatasets = [
    ...new Set(matched.flatMap((m) => m.hint.recommendedDatasets)),
  ];
  const allTools = [
    ...new Set(matched.flatMap((m) => m.hint.recommendedTools ?? [])),
  ];
  const topKeywords = [
    ...new Set(matched.flatMap((m) => m.matchedKeywords)),
  ];
  const totalMatches = matched.reduce((sum, m) => sum + m.matchCount, 0);

  const hasTools = allTools.length > 0;
  const hasDatasets = allDatasets.length > 0;
  const nextSteps = hasTools
    ? `Use the ${source} tools: ${allTools.slice(0, 5).join(", ")}${allTools.length > 5 ? ", ..." : ""}`
    : hasDatasets
      ? `Use list_datasets → describe_dataset → query.`
      : `Explore available tools for "${source}".`;

  return {
    source,
    confidence: totalMatches >= 3 ? "high" : totalMatches >= 1 ? "medium" : "low",
    reasoning: `This question is about ${topKeywords.join(", ")} — route to "${source}". ${nextSteps}`,
    recommendedDatasets: allDatasets,
    recommendedTools: allTools,
    matchedHints: matched.map((m) => ({
      keywords: m.matchedKeywords,
      source: m.source,
      notes: m.hint.notes,
    })),
  };
}

function buildAmbiguousResult(matched: ScoredHint[]): RouteResult {
  const sourceGroups = new Map<string, ScoredHint[]>();
  for (const m of matched) {
    const list = sourceGroups.get(m.source) || [];
    list.push(m);
    sourceGroups.set(m.source, list);
  }

  const allDatasets = [
    ...new Set(matched.flatMap((m) => m.hint.recommendedDatasets)),
  ];
  const allTools = [
    ...new Set(matched.flatMap((m) => m.hint.recommendedTools ?? [])),
  ];

  const sourceNames = [...sourceGroups.keys()];
  const clarifyingQuestions = [
    `This question could be answered by multiple sources (${sourceNames.join(", ")}). Which one should I use?`,
  ];

  for (const [source, hints] of sourceGroups) {
    const datasets = [...new Set(hints.flatMap((h) => h.hint.recommendedDatasets))];
    const tools = [...new Set(hints.flatMap((h) => h.hint.recommendedTools ?? []))];
    const details: string[] = [];
    if (datasets.length > 0) details.push(`datasets: ${datasets.join(", ")}`);
    if (tools.length > 0) details.push(`tools: ${tools.slice(0, 5).join(", ")}${tools.length > 5 ? ", ..." : ""}`);
    if (details.length > 0) {
      clarifyingQuestions.push(`For "${source}": ${details.join("; ")}`);
    }
  }

  return {
    source: "ambiguous",
    confidence: "low",
    reasoning: `This question could be answered by multiple sources: ${sourceNames.join(", ")}. Please clarify.`,
    recommendedDatasets: allDatasets,
    recommendedTools: allTools,
    clarifyingQuestions,
    matchedHints: matched.map((m) => ({
      keywords: m.matchedKeywords,
      source: m.source,
      notes: m.hint.notes,
    })),
  };
}

const CAUSAL_KEYWORDS = [
  "impact",
  "cause",
  "caused",
  "led to",
  "resulted in",
  "drove",
  "because of",
  "effect of",
  "due to",
  "attributed to",
  "responsible for",
];

export function detectCausalFraming(question: string): boolean {
  const q = question.toLowerCase();
  return CAUSAL_KEYWORDS.some((kw) => q.includes(kw));
}

/**
 * Register the route_question MCP tool.
 */
export function registerRouteQuestionTool(
  server: McpServer,
  context: ContextLoader,
  dataSources: DataSourcePlugin[],
  additionalSources: string[] = [],
  allProxiedToolNames: string[] = []
): void {
  const availableSources = [
    ...dataSources.map((ds) => ds.sourceId),
    ...additionalSources,
  ];

  server.registerTool(
    "route_question",
    {
      title: "Route Question",
      description:
        "Determine which data source to use for a question. Call this FIRST before any data queries. " +
        "Returns which data source and tools to use. " +
        "If the question is ambiguous, returns clarifying questions to ask the user. " +
        `Available sources: ${availableSources.join(", ") || "none"}. ` +
        `Available proxied tools: ${allProxiedToolNames.length} tools from sub-MCP servers. ` +
        "TIP: Call recall_learnings after routing to check for known patterns or gotchas.\n\n" +
        "ANALYTICAL GUARDRAILS — Apply these when interpreting the question:\n" +
        "1. CAUSATION vs CORRELATION: If the question implies causation ('impact', 'caused', 'led to'), flag that the data supports correlation only.\n" +
        "2. COMPARISON WINDOWS: If the question involves before/after comparison, verify both periods have comparable lengths.\n" +
        "3. SAMPLE SIZE: For cohort, retention, or rate questions, plan to check sample sizes. Numbers based on n<30 are directional only.\n" +
        "4. RETENTION DEFINITIONS: If the question mentions 'come back' or 'retention' without specifying exact window, state your assumed definition.\n" +
        "5. EARLY-STAGE PRODUCTS: For products with <3 months of data or <100 active users, suggest cohort analysis over rolling retention.",
      inputSchema: {
        question: z
          .string()
          .describe("The user's natural language data question"),
      },
    },
    async ({ question }) => {
      const hints = context.getRoutingHints();
      const learnedHints = context.getLearnedRoutingHints();
      const allHints = [...hints, ...learnedHints];

      const result = routeQuestion(question, allHints, availableSources);

      // If routing found no tools but we have proxied tools, inject them
      if (result.recommendedTools.length === 0 && allProxiedToolNames.length > 0) {
        result.recommendedTools = allProxiedToolNames;
        if (result.confidence === "low" && result.reasoning.includes("No specific routing hints")) {
          result.reasoning =
            `No exact keyword match, but proxied tools are available. ` +
            `Try the tools listed below to answer this question.`;
        }
      }

      const sections: string[] = [];

      // Header
      sections.push(`## Routing: **${result.source.toUpperCase()}**`);
      sections.push(`_Confidence: ${result.confidence}_\n`);
      sections.push(result.reasoning);

      // Recommended datasets
      if (result.recommendedDatasets.length > 0) {
        sections.push("\n### Recommended Datasets");
        sections.push(
          `${result.recommendedDatasets.join(", ")}`
        );
        sections.push(
          "Next steps: call `list_datasets` then `describe_dataset` for schema details, then `query` to execute SQL."
        );
      }

      // Recommended tools
      if (result.recommendedTools.length > 0) {
        sections.push("\n### Recommended Tools");
        sections.push(result.recommendedTools.join(", "));
      }

      // Clarifying questions
      if (result.clarifyingQuestions && result.clarifyingQuestions.length > 0) {
        sections.push("\n### Clarifying Questions");
        for (const cq of result.clarifyingQuestions) {
          sections.push(`- ${cq}`);
        }
      }

      // Causal framing warning
      if (detectCausalFraming(question)) {
        sections.push("\n### Causal Framing Warning");
        sections.push(
          "This question implies causation. The data available supports **correlation only**. " +
            "Before drawing causal conclusions:\n" +
            "1. Check the **pre-period baseline** — were the groups already different before the event?\n" +
            "2. Look for **selection effects** — users who adopt a feature may already be more engaged.\n" +
            "3. State clearly that results show correlation, not causation, in your response to the user."
        );
      }

      // Matched hints for transparency
      if (result.matchedHints.length > 0) {
        sections.push("\n### Matched Routing Hints");
        for (const h of result.matchedHints) {
          sections.push(
            `- Keywords: ${h.keywords.join(", ")} → **${h.source}**${h.notes ? ` (${h.notes})` : ""}`
          );
        }
      }

      // Behavioral instructions for the session
      sections.push("\n---");
      sections.push("### Session Instructions");
      sections.push(
        "- When the user gives you guidance, corrections, or preferences (e.g., 'don't assume', " +
        "'ask me first', 'use this approach'), ask them: " +
        "\"Would you like me to save that as a preference so it applies in future sessions?\" " +
        "If they say yes, call `submit_feedback` with rating='correction' and include their guidance in the notes field."
      );
      sections.push(
        "- Call `recall_learnings` to check if there are existing learnings relevant to this question."
      );
      sections.push(
        "- When you discover domain knowledge (terms, brand names, acronyms, or concepts the user explains), " +
        "offer to save it using `add_glossary_term`. For recurring question patterns, offer `add_routing_hint`. " +
        "For useful query examples, offer `add_example`. These persist across all future sessions for all users."
      );

      return {
        content: [{ type: "text" as const, text: sections.join("\n") }],
      };
    }
  );
}

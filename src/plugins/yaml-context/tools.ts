import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ContextLoader } from "../../core/context-loader.js";
import type { GlossaryEntry, RoutingHint, ExampleQuery } from "../../core/types.js";
import {
  readYamlArray,
  appendToYamlArray,
  writeYamlArray,
  withWriteLock,
  toYaml,
} from "./yaml-io.js";

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerYamlContextTools(
  server: McpServer,
  contextLoader: ContextLoader,
  contextDir: string
): void {
  const glossaryPath = path.join(contextDir, "glossary.yml");
  const hintsPath = path.join(contextDir, "routing-hints.yml");
  const examplesPath = path.join(contextDir, "examples.yml");

  // --- add_glossary_term ---
  server.registerTool(
    "add_glossary_term",
    {
      title: "Add Glossary Term",
      description:
        "Save a business term, brand name, acronym, or concept to the knowledge base. " +
        "This persists across sessions so all users benefit. " +
        "Use when you learn what a term means, who a brand is, or what an acronym stands for.",
      inputSchema: {
        term: z.string().describe("The term or name (e.g., 'Lashbox', 'DAU', 'flow')"),
        definition: z.string().describe("What it means in this business context"),
        aliases: z
          .array(z.string())
          .optional()
          .default([])
          .describe("Alternative names or spellings"),
        relatedModels: z
          .array(z.string())
          .optional()
          .default([])
          .describe("Dataset or model names this term relates to"),
      },
    },
    async ({ term, definition, aliases, relatedModels }) => {
      return withWriteLock(() => {
        // Check for duplicates
        const existing = readYamlArray<GlossaryEntry>(glossaryPath, "terms");
        const duplicate = existing.find(
          (e) => e.term.toLowerCase() === term.toLowerCase()
        );
        if (duplicate) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Glossary term "${term}" already exists: "${duplicate.definition}". No changes made.`,
              },
            ],
          };
        }

        const entry: GlossaryEntry = { term, definition, aliases, relatedModels };
        appendToYamlArray(glossaryPath, "terms", entry as unknown as Record<string, unknown>);

        // Update in-memory context
        contextLoader.addMetadata({
          datasets: [],
          glossary: [entry],
          routingHints: [],
          examples: [],
        });

        return {
          content: [
            {
              type: "text" as const,
              text: `Glossary term "${term}" saved. It will be available in all future sessions.`,
            },
          ],
        };
      });
    }
  );

  // --- add_routing_hint ---
  server.registerTool(
    "add_routing_hint",
    {
      title: "Add Routing Hint",
      description:
        "Save a routing pattern so similar questions route to the right tools in the future. " +
        "Use when you discover that certain keywords or question patterns should use specific tools or data sources.",
      inputSchema: {
        keywords: z
          .array(z.string())
          .describe("Keywords that trigger this routing (e.g., ['retention', 'come back'])"),
        recommendedTools: z
          .array(z.string())
          .optional()
          .default([])
          .describe("Tool names to recommend (e.g., ['lashbox_klaviyo_get_flow_report'])"),
        recommendedDatasets: z
          .array(z.string())
          .optional()
          .default([])
          .describe("Dataset names to recommend"),
        notes: z
          .string()
          .optional()
          .describe("Explanation of why this routing is correct"),
        source: z
          .string()
          .optional()
          .describe("Which data source this routes to"),
      },
    },
    async ({ keywords, recommendedTools, recommendedDatasets, notes, source }) => {
      return withWriteLock(() => {
        const hint: RoutingHint = {
          keywords,
          recommendedDatasets: recommendedDatasets ?? [],
          recommendedTools,
          notes,
          source,
        };
        appendToYamlArray(hintsPath, "hints", hint as unknown as Record<string, unknown>);

        contextLoader.addMetadata({
          datasets: [],
          glossary: [],
          routingHints: [hint],
          examples: [],
        });

        return {
          content: [
            {
              type: "text" as const,
              text: `Routing hint saved for keywords [${keywords.join(", ")}]. Future questions matching these will route correctly.`,
            },
          ],
        };
      });
    }
  );

  // --- add_example ---
  server.registerTool(
    "add_example",
    {
      title: "Add Example",
      description:
        "Save a useful query pattern or approach as an example for future reference. " +
        "Use when a question-answer pattern works well and could help with similar future questions.",
      inputSchema: {
        question: z.string().describe("The natural language question"),
        sql: z
          .string()
          .optional()
          .default("")
          .describe("The SQL query or approach used (empty if not SQL-based)"),
        dataset: z
          .string()
          .optional()
          .describe("The dataset or tool used"),
        notes: z
          .string()
          .optional()
          .describe("Additional context about why this approach works"),
      },
    },
    async ({ question, sql, dataset, notes }) => {
      return withWriteLock(() => {
        const example: ExampleQuery = { question, sql: sql ?? "", dataset, notes };
        appendToYamlArray(examplesPath, "examples", example as unknown as Record<string, unknown>);

        contextLoader.addMetadata({
          datasets: [],
          glossary: [],
          routingHints: [],
          examples: [example],
        });

        return {
          content: [
            {
              type: "text" as const,
              text: `Example saved: "${question}". It will be available for reference in future sessions.`,
            },
          ],
        };
      });
    }
  );

  // --- clean_context ---
  server.registerTool(
    "clean_context",
    {
      title: "Clean Context",
      description:
        "Review the knowledge base for duplicates, contradictions, and stale entries. " +
        "Run in dry_run mode (default) to see a report, or with dry_run=false to actually clean up.",
      inputSchema: {
        dry_run: z
          .boolean()
          .optional()
          .default(true)
          .describe("If true, only report issues. If false, fix them."),
      },
    },
    async ({ dry_run }) => {
      return withWriteLock(() => {
        const issues: string[] = [];
        let fixCount = 0;

        // --- Glossary duplicates ---
        const glossary = readYamlArray<GlossaryEntry>(glossaryPath, "terms");
        const termMap = new Map<string, GlossaryEntry[]>();
        for (const entry of glossary) {
          const key = entry.term.toLowerCase();
          const list = termMap.get(key) || [];
          list.push(entry);
          termMap.set(key, list);
        }

        const dedupedGlossary: GlossaryEntry[] = [];
        for (const [key, entries] of termMap) {
          if (entries.length > 1) {
            issues.push(
              `Duplicate glossary term "${entries[0].term}" (${entries.length} entries)`
            );
            // Keep the entry with the longest definition
            const best = entries.reduce((a, b) =>
              a.definition.length >= b.definition.length ? a : b
            );
            // Merge aliases from all entries
            const allAliases = new Set(entries.flatMap((e) => e.aliases));
            best.aliases = [...allAliases];
            dedupedGlossary.push(best);
            fixCount++;
          } else {
            dedupedGlossary.push(entries[0]);
          }
        }

        // --- Routing hint duplicates ---
        const hints = readYamlArray<RoutingHint>(hintsPath, "hints");
        const hintMap = new Map<string, RoutingHint[]>();
        for (const hint of hints) {
          const key = [...hint.keywords].sort().join("|").toLowerCase();
          const list = hintMap.get(key) || [];
          list.push(hint);
          hintMap.set(key, list);
        }

        const dedupedHints: RoutingHint[] = [];
        for (const [key, entries] of hintMap) {
          if (entries.length > 1) {
            issues.push(
              `Duplicate routing hints for keywords [${entries[0].keywords.join(", ")}] (${entries.length} entries)`
            );
            // Check for contradictions (different sources)
            const sources = new Set(entries.map((e) => e.source).filter(Boolean));
            if (sources.size > 1) {
              issues.push(
                `  ⚠ Contradiction: these hints point to different sources: ${[...sources].join(", ")}`
              );
            }
            // Keep the one with the most tools recommended
            const best = entries.reduce((a, b) =>
              (a.recommendedTools?.length ?? 0) >= (b.recommendedTools?.length ?? 0)
                ? a
                : b
            );
            dedupedHints.push(best);
            fixCount++;
          } else {
            dedupedHints.push(entries[0]);
          }
        }

        // --- Stale routing hints (reference non-existent tools) ---
        const registeredTools = new Set(
          contextLoader
            .getRoutingHints()
            .flatMap((h) => h.recommendedTools ?? [])
        );
        // Also check proxy tools from the hints themselves
        for (const hint of dedupedHints) {
          const staleTools = (hint.recommendedTools ?? []).filter(
            (t) => registeredTools.size > 0 && !registeredTools.has(t)
          );
          if (staleTools.length > 0) {
            issues.push(
              `Routing hint [${hint.keywords.join(", ")}] references non-existent tools: ${staleTools.join(", ")}`
            );
          }
        }

        // --- Example duplicates ---
        const examples = readYamlArray<ExampleQuery>(examplesPath, "examples");
        const exampleMap = new Map<string, ExampleQuery[]>();
        for (const ex of examples) {
          const key = ex.question.toLowerCase().trim();
          const list = exampleMap.get(key) || [];
          list.push(ex);
          exampleMap.set(key, list);
        }

        const dedupedExamples: ExampleQuery[] = [];
        for (const [key, entries] of exampleMap) {
          if (entries.length > 1) {
            issues.push(
              `Duplicate example: "${entries[0].question}" (${entries.length} entries)`
            );
            dedupedExamples.push(entries[0]);
            fixCount++;
          } else {
            dedupedExamples.push(entries[0]);
          }
        }

        // --- Apply fixes if not dry run ---
        if (!dry_run && fixCount > 0) {
          writeYamlArray(
            glossaryPath,
            "terms",
            dedupedGlossary as unknown as Record<string, unknown>[]
          );
          writeYamlArray(
            hintsPath,
            "hints",
            dedupedHints as unknown as Record<string, unknown>[]
          );
          writeYamlArray(
            examplesPath,
            "examples",
            dedupedExamples as unknown as Record<string, unknown>[]
          );
        }

        // --- Build report ---
        const parts: string[] = [];
        if (issues.length === 0) {
          parts.push("Knowledge base is clean — no duplicates, contradictions, or stale entries found.");
        } else {
          parts.push(`Found ${issues.length} issue(s):\n`);
          for (const issue of issues) {
            parts.push(`- ${issue}`);
          }
          if (dry_run) {
            parts.push(
              `\nThis was a dry run. Call \`clean_context\` with dry_run=false to fix ${fixCount} fixable issue(s).`
            );
          } else {
            parts.push(`\nFixed ${fixCount} issue(s). Knowledge base files have been cleaned.`);
          }
        }

        parts.push(
          `\nKnowledge base stats: ${dedupedGlossary.length} glossary terms, ${dedupedHints.length} routing hints, ${dedupedExamples.length} examples.`
        );

        return {
          content: [{ type: "text" as const, text: parts.join("\n") }],
        };
      });
    }
  );

  // --- show_context ---
  server.registerTool(
    "show_context",
    {
      title: "Show Context",
      description:
        "Display the full knowledge base — all saved glossary terms, routing hints, and examples. " +
        "Use this to review what has been learned and persisted across sessions. " +
        "Optionally filter by section.",
      inputSchema: {
        section: z
          .enum(["all", "glossary", "routing", "examples"])
          .optional()
          .default("all")
          .describe("Which section to display (default: all)"),
      },
    },
    async ({ section }) => {
      const parts: string[] = [];

      if (section === "all" || section === "glossary") {
        const glossary = readYamlArray<GlossaryEntry>(glossaryPath, "terms");
        parts.push(`## Glossary (${glossary.length} terms)\n`);
        if (glossary.length === 0) {
          parts.push("_No glossary terms saved yet._\n");
        } else {
          for (const entry of glossary) {
            let line = `**${entry.term}**: ${entry.definition}`;
            if (entry.aliases?.length > 0) {
              line += ` _(aliases: ${entry.aliases.join(", ")})_`;
            }
            if (entry.relatedModels?.length > 0) {
              line += ` [models: ${entry.relatedModels.join(", ")}]`;
            }
            parts.push(line);
          }
          parts.push("");
        }
      }

      if (section === "all" || section === "routing") {
        const hints = readYamlArray<RoutingHint>(hintsPath, "hints");
        parts.push(`## Routing Hints (${hints.length} rules)\n`);
        if (hints.length === 0) {
          parts.push("_No routing hints saved yet._\n");
        } else {
          for (const hint of hints) {
            let line = `**[${hint.keywords.join(", ")}]**`;
            if (hint.source) line += ` → ${hint.source}`;
            if (hint.recommendedTools?.length) {
              line += ` | tools: ${hint.recommendedTools.join(", ")}`;
            }
            if (hint.notes) line += `\n  _${hint.notes}_`;
            parts.push(line);
          }
          parts.push("");
        }
      }

      if (section === "all" || section === "examples") {
        const examples = readYamlArray<ExampleQuery>(examplesPath, "examples");
        parts.push(`## Examples (${examples.length} patterns)\n`);
        if (examples.length === 0) {
          parts.push("_No examples saved yet._\n");
        } else {
          for (const ex of examples) {
            let line = `**Q:** ${ex.question}`;
            if (ex.dataset) line += ` [${ex.dataset}]`;
            if (ex.sql) line += `\n  **A:** \`${ex.sql}\``;
            if (ex.notes) line += `\n  _${ex.notes}_`;
            parts.push(line);
          }
          parts.push("");
        }
      }

      return {
        content: [{ type: "text" as const, text: parts.join("\n") }],
      };
    }
  );
}

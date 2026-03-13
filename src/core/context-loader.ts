import type {
  DatasetDetail,
  DatasetInfo,
  ExampleQuery,
  GlossaryEntry,
  RoutingHint,
} from "./types.js";
import type { MetadataBundle } from "./plugin-types.js";
import { searchGlossary } from "./glossary.js";
import { getExamplesForDataset } from "./examples.js";
import type { LearningStore } from "./learning/store.js";

/**
 * Aggregates metadata from all plugins and provides search/lookup.
 * Unlike the Livepeer-specific ContextLoader, this has no built-in
 * dbt or file loading — all data comes from plugin MetadataBundles.
 */
export class ContextLoader {
  private datasets = new Map<string, DatasetDetail>();
  private glossary: GlossaryEntry[] = [];
  private examples: ExampleQuery[] = [];
  private routingHints: RoutingHint[] = [];
  private learningStore: LearningStore | null = null;

  /**
   * Merge metadata from plugins into the context.
   * Can be called multiple times as plugins load.
   */
  addMetadata(bundle: MetadataBundle): void {
    for (const dataset of bundle.datasets) {
      this.datasets.set(dataset.name, dataset);
    }
    this.glossary.push(...bundle.glossary);
    this.examples.push(...bundle.examples);
    this.routingHints.push(...bundle.routingHints);

    // Cross-reference examples to datasets
    for (const example of bundle.examples) {
      if (example.dataset) {
        const dataset = this.datasets.get(example.dataset);
        if (dataset && !dataset.exampleQueries.includes(example)) {
          dataset.exampleQueries.push(example);
        }
      }
    }
  }

  listDatasets(): DatasetInfo[] {
    return Array.from(this.datasets.values()).map((d) => ({
      name: d.name,
      description: d.description,
      schemaPath: d.schemaPath,
      tags: d.tags,
      materializedAs: d.materializedAs,
      keyFields: d.keyFields,
      commonUseCases: d.commonUseCases,
    }));
  }

  describeDataset(name: string): DatasetDetail | undefined {
    return this.datasets.get(name);
  }

  getGlossary(query?: string): GlossaryEntry[] {
    return searchGlossary(this.glossary, query);
  }

  getExamples(datasetName?: string): ExampleQuery[] {
    if (datasetName) {
      return getExamplesForDataset(this.examples, datasetName);
    }
    return this.examples;
  }

  getRoutingHints(): RoutingHint[] {
    return this.routingHints;
  }

  /** Inject a learning store for dynamic context enrichment. */
  setLearningStore(store: LearningStore): void {
    this.learningStore = store;
  }

  /** Get corrections/gotchas for a dataset from past learnings. */
  getCorrections(datasetName: string): string[] {
    if (!this.learningStore) return [];

    const learnings = this.learningStore.searchLearnings(datasetName, 5);
    return learnings
      .filter((l) => l.category === "gotcha" || l.category === "query_pattern")
      .map((l) => {
        let tip = l.description;
        if (l.pattern?.recommendedApproach) {
          tip += ` Recommended: ${l.pattern.recommendedApproach}`;
        }
        return tip;
      });
  }

  /** Get routing hints derived from past feedback. */
  getLearnedRoutingHints(): RoutingHint[] {
    if (!this.learningStore) return [];

    return this.learningStore
      .searchLearnings("routing", 10)
      .filter((l) => l.category === "routing_rule")
      .map((l) => ({
        keywords: l.keywords,
        recommendedDatasets: l.pattern?.dataset ? [l.pattern.dataset] : [],
        notes: `[Learned] ${l.description}`,
      }));
  }

  /** Get all domain keywords (derived from glossary, routing hints, dataset names). */
  getDomainKeywords(): string[] {
    const keywords = new Set<string>();

    for (const entry of this.glossary) {
      keywords.add(entry.term.toLowerCase());
      for (const alias of entry.aliases) {
        keywords.add(alias.toLowerCase());
      }
    }

    for (const hint of this.routingHints) {
      for (const kw of hint.keywords) {
        keywords.add(kw.toLowerCase());
      }
    }

    for (const name of this.datasets.keys()) {
      keywords.add(name.toLowerCase());
    }

    return Array.from(keywords);
  }
}

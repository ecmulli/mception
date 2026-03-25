// ---------------------------------------------------------------------------
// Dataset & schema types
// ---------------------------------------------------------------------------

export interface DatasetInfo {
  name: string;
  description: string;
  schemaPath: string;
  tags: string[];
  materializedAs: string;
  keyFields: string[];
  commonUseCases: string[];
}

export interface ColumnInfo {
  name: string;
  description: string;
  dataType: string;
  tests: string[];
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  foreignKeyTarget?: { model: string; field: string };
}

export interface Relationship {
  fromColumn: string;
  toModel: string;
  toColumn: string;
}

export interface DatasetDetail extends DatasetInfo {
  columns: ColumnInfo[];
  relationships: Relationship[];
  queryTips: string[];
  exampleQueries: ExampleQuery[];
  knownLimitations: string[];
}

// ---------------------------------------------------------------------------
// Context types (glossary, examples, routing)
// ---------------------------------------------------------------------------

export interface ExampleQuery {
  question: string;
  sql: string;
  dataset?: string;
  notes?: string;
}

export interface GlossaryEntry {
  term: string;
  definition: string;
  aliases: string[];
  relatedModels: string[];
}

/** Generic data source identifier — any string, not a fixed union. */
export type DataSource = string;

export interface RoutingHint {
  keywords: string[];
  recommendedDatasets: string[];
  /** Recommended prefixed tool names (e.g., ["acme_get_campaigns"]) */
  recommendedTools?: string[];
  notes?: string;
  /** Source identifier from a DataSourcePlugin or proxy name */
  source?: DataSource;
}

export interface RouteResult {
  /** Source identifier or "ambiguous" if multiple sources match */
  source: DataSource | "ambiguous";
  confidence: "high" | "medium" | "low";
  reasoning: string;
  recommendedDatasets: string[];
  /** Recommended tools (generic — not PostHog-specific) */
  recommendedTools: string[];
  clarifyingQuestions?: string[];
  matchedHints: {
    keywords: string[];
    source: string;
    notes?: string;
  }[];
}

// ---------------------------------------------------------------------------
// Query result (also defined in plugin-types.ts for plugins — re-exported here)
// ---------------------------------------------------------------------------

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  executionTimeMs: number;
}

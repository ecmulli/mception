/** A single feedback entry stored in the learning log. */
export interface FeedbackEntry {
  id: string;
  timestamp: string;

  // What happened
  toolUsed: string;
  originalQuestion: string;
  sqlExecuted?: string;
  datasetUsed?: string;
  routeChosen?: string;

  // Outcome
  rating: "positive" | "negative" | "correction";
  correctedSql?: string;
  correctedAnswer?: string;
  errorMessage?: string;

  // Context
  notes?: string;
  tags?: string[];
}

/** A distilled learning derived from one or more feedback entries. */
export interface Learning {
  id: string;
  createdAt: string;
  updatedAt: string;

  category:
    | "query_pattern"
    | "routing_rule"
    | "glossary_addition"
    | "gotcha"
    | "example";

  keywords: string[];
  description: string;

  pattern?: {
    questionPattern: string;
    recommendedApproach: string;
    exampleSql?: string;
    dataset?: string;
  };

  sourceEntryIds: string[];
  confidence: number;
  useCount: number;
}

/** Configuration for the learning system. */
export interface LearningConfig {
  enabled: boolean;
  storagePath: string;
  maxEntriesInMemory: number;
  feedbackLogFile: string;
  learningsFile: string;
}

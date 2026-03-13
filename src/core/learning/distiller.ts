import type { FeedbackEntry, Learning } from "./types.js";
import type { LearningStore } from "./store.js";

const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "what", "how", "many",
  "much", "did", "do", "does", "can", "could", "would", "will", "from",
  "for", "with", "this", "that", "in", "on", "at", "to", "of", "by",
  "our", "my", "we", "me", "i", "and", "or", "but", "not", "no",
]);

/** Extract searchable keywords from a feedback entry. */
function extractKeywords(entry: FeedbackEntry): string[] {
  const words = new Set<string>();
  if (entry.datasetUsed) words.add(entry.datasetUsed);
  if (entry.toolUsed) words.add(entry.toolUsed);
  if (entry.tags) entry.tags.forEach((t) => words.add(t));

  const questionWords = entry.originalQuestion
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  questionWords.forEach((w) => words.add(w));

  return [...words];
}

export class LearningDistiller {
  constructor(private store: LearningStore) {}

  /**
   * Process recent feedback and generate learnings.
   * Returns learnings that were created (for potential proposals).
   */
  distill(): Learning[] {
    const recent = this.store.getRecentFeedback(50);
    const groups = this.groupByTopic(recent);
    const created: Learning[] = [];

    for (const [_topic, entries] of groups) {
      const learning = this.processGroup(entries);
      if (learning) {
        created.push(learning);
      }
    }

    return created;
  }

  private groupByTopic(
    entries: FeedbackEntry[]
  ): Map<string, FeedbackEntry[]> {
    const groups = new Map<string, FeedbackEntry[]>();
    for (const entry of entries) {
      const key = `${entry.toolUsed}:${entry.datasetUsed || "general"}`;
      const existing = groups.get(key) || [];
      existing.push(entry);
      groups.set(key, existing);
    }
    return groups;
  }

  private processGroup(entries: FeedbackEntry[]): Learning | null {
    // Corrections are highest value
    const corrections = entries.filter((e) => e.rating === "correction");
    if (corrections.length > 0) {
      return this.processCorrections(corrections);
    }

    // Repeated failures suggest a gotcha
    const negatives = entries.filter((e) => e.rating === "negative");
    if (negatives.length >= 2) {
      return this.processRepeatedFailures(negatives);
    }

    // Successful patterns worth preserving
    const positives = entries.filter(
      (e) => e.rating === "positive" && e.sqlExecuted
    );
    if (positives.length >= 2) {
      return this.processSuccessfulPatterns(positives);
    }

    return null;
  }

  private processCorrections(corrections: FeedbackEntry[]): Learning {
    const latest = corrections[corrections.length - 1];
    const dataset = latest.datasetUsed || "unknown";

    // Check for existing learning to boost confidence.
    const byDataset =
      dataset !== "unknown"
        ? this.store.searchLearnings(dataset, 5)
        : [];
    const byQuestion = this.store.searchLearnings(
      latest.originalQuestion.slice(0, 50),
      3
    );
    const seen = new Set<string>();
    const candidates = [...byDataset, ...byQuestion].filter((l) => {
      if (seen.has(l.id)) return false;
      seen.add(l.id);
      return true;
    });
    const match = candidates.find(
      (l) => l.category === "query_pattern" || l.category === "gotcha"
    );
    const baseConfidence = match
      ? Math.min(match.confidence + 0.2, 1.0)
      : 0.6;

    const id = this.store.saveLearning({
      category: "query_pattern",
      keywords: extractKeywords(latest),
      description: `Correction for ${dataset}: ${latest.notes || "see corrected SQL"}`,
      pattern: {
        questionPattern: latest.originalQuestion,
        recommendedApproach: latest.notes || "Use corrected SQL",
        exampleSql: latest.correctedSql,
        dataset: latest.datasetUsed,
      },
      sourceEntryIds: corrections.map((c) => c.id),
      confidence: baseConfidence,
      useCount: 0,
    });

    return this.store
      .getAllLearnings()
      .find((l) => l.id === id)!;
  }

  private processRepeatedFailures(negatives: FeedbackEntry[]): Learning {
    const latest = negatives[0];
    const dataset = latest.datasetUsed || "unknown";
    const errorPatterns = negatives
      .map((n) => n.errorMessage)
      .filter(Boolean) as string[];
    const commonError = this.findCommonPrefix(errorPatterns);

    const id = this.store.saveLearning({
      category: "gotcha",
      keywords: extractKeywords(latest),
      description:
        `Known issue with ${dataset} (${latest.toolUsed}): queries frequently fail. ` +
        (commonError
          ? `Common error: ${commonError}`
          : "Check column names and syntax carefully."),
      pattern: {
        questionPattern: latest.originalQuestion,
        recommendedApproach:
          "Verify column names with describe_dataset before querying. " +
          (latest.notes || ""),
        dataset: latest.datasetUsed,
      },
      sourceEntryIds: negatives.map((n) => n.id),
      confidence: 0.5,
      useCount: 0,
    });

    return this.store
      .getAllLearnings()
      .find((l) => l.id === id)!;
  }

  private processSuccessfulPatterns(positives: FeedbackEntry[]): Learning {
    const best = positives[positives.length - 1];

    const id = this.store.saveLearning({
      category: "example",
      keywords: extractKeywords(best),
      description: `Successful query pattern for: ${best.originalQuestion}`,
      pattern: {
        questionPattern: best.originalQuestion,
        recommendedApproach: best.notes || "This query pattern worked well",
        exampleSql: best.sqlExecuted,
        dataset: best.datasetUsed,
      },
      sourceEntryIds: positives.map((p) => p.id),
      confidence: 0.4 + positives.length * 0.1,
      useCount: 0,
    });

    return this.store
      .getAllLearnings()
      .find((l) => l.id === id)!;
  }

  private findCommonPrefix(strings: string[]): string | null {
    if (strings.length < 2) return strings[0] || null;
    const sorted = strings.sort();
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    let i = 0;
    while (i < first.length && first[i] === last[i]) i++;
    const common = first.slice(0, i).trim();
    return common.length > 10 ? common : null;
  }
}

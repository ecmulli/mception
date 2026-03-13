import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { FeedbackEntry, Learning, LearningConfig } from "./types.js";

export class LearningStore {
  private feedbackIndex: FeedbackEntry[] = [];
  private learningsIndex: Learning[] = [];
  private feedbackPath: string;
  private learningsPath: string;
  private initialized = false;

  constructor(private config: LearningConfig) {
    this.feedbackPath = path.join(config.storagePath, config.feedbackLogFile);
    this.learningsPath = path.join(config.storagePath, config.learningsFile);
  }

  /** Load existing entries into memory. Safe to call multiple times. */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    fs.mkdirSync(this.config.storagePath, { recursive: true });

    this.feedbackIndex = this.loadJsonl<FeedbackEntry>(this.feedbackPath);
    this.learningsIndex = this.loadJsonl<Learning>(this.learningsPath);

    this.initialized = true;
    console.error(
      `Learning store loaded: ${this.feedbackIndex.length} feedback entries, ` +
        `${this.learningsIndex.length} learnings`
    );
  }

  /** Append a feedback entry. Returns the generated ID. */
  appendFeedback(entry: Omit<FeedbackEntry, "id" | "timestamp">): string {
    const full: FeedbackEntry = {
      ...entry,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
    };

    this.feedbackIndex.push(full);
    this.appendToFile(this.feedbackPath, full);

    if (this.feedbackIndex.length > this.config.maxEntriesInMemory) {
      this.feedbackIndex = this.feedbackIndex.slice(
        -this.config.maxEntriesInMemory
      );
    }

    return full.id;
  }

  /** Save a learning. Returns the generated ID. */
  saveLearning(
    learning: Omit<Learning, "id" | "createdAt" | "updatedAt">
  ): string {
    const now = new Date().toISOString();
    const full: Learning = {
      ...learning,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };

    this.learningsIndex.push(full);
    this.appendToFile(this.learningsPath, full);
    return full.id;
  }

  /** Search feedback entries by keyword across question, SQL, notes. */
  searchFeedback(query: string, limit = 10): FeedbackEntry[] {
    const q = query.toLowerCase();
    return this.feedbackIndex
      .filter(
        (e) =>
          e.originalQuestion.toLowerCase().includes(q) ||
          (e.sqlExecuted && e.sqlExecuted.toLowerCase().includes(q)) ||
          (e.notes && e.notes.toLowerCase().includes(q)) ||
          (e.tags && e.tags.some((t) => t.toLowerCase().includes(q)))
      )
      .slice(-limit);
  }

  /** Search learnings by keyword, sorted by confidence descending. */
  searchLearnings(query: string, limit = 10): Learning[] {
    const q = query.toLowerCase();
    return this.learningsIndex
      .filter(
        (l) =>
          l.keywords.some((kw) => kw.toLowerCase().includes(q)) ||
          l.description.toLowerCase().includes(q) ||
          (l.pattern?.questionPattern.toLowerCase().includes(q) ?? false)
      )
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, limit);
  }

  /** Get recent feedback entries. */
  getRecentFeedback(limit = 20): FeedbackEntry[] {
    return this.feedbackIndex.slice(-limit);
  }

  /** Get all learnings sorted by confidence. */
  getAllLearnings(): Learning[] {
    return [...this.learningsIndex].sort((a, b) => b.confidence - a.confidence);
  }

  /** Get feedback stats. */
  getStats(): {
    totalFeedback: number;
    totalLearnings: number;
    positiveRate: number;
  } {
    const total = this.feedbackIndex.length;
    const positive = this.feedbackIndex.filter(
      (e) => e.rating === "positive"
    ).length;
    return {
      totalFeedback: total,
      totalLearnings: this.learningsIndex.length,
      positiveRate: total > 0 ? positive / total : 0,
    };
  }

  private loadJsonl<T>(filePath: string): T[] {
    if (!fs.existsSync(filePath)) return [];

    const content = fs.readFileSync(filePath, "utf8");
    const entries: T[] = [];

    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        entries.push(JSON.parse(trimmed) as T);
      } catch {
        console.error(
          `Warning: Skipping malformed JSONL line in ${filePath}`
        );
      }
    }

    return entries;
  }

  private appendToFile(filePath: string, entry: unknown): void {
    try {
      fs.appendFileSync(filePath, JSON.stringify(entry) + "\n", "utf8");
    } catch (err) {
      console.error(
        `Warning: Failed to write to ${filePath}: ${err instanceof Error ? err.message : err}`
      );
    }
  }
}

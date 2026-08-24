export type Importance =
  | "CRITICAL"
  | "IMPORTANT"
  | "NORMAL"
  | "TEMPORARY"
  | "CONVERSATIONAL";

export type MemoryStatus =
  | "confirmed"
  | "user-provided"
  | "updated"
  | "temporary"
  | "inferred"
  | "unknown";

export interface HistoryEntry {
  date: string;
  change: string;
}

export interface MemoryFrontmatter {
  title: string;
  category: string;
  type: string;
  importance: Importance;
  status: MemoryStatus;
  created: string;
  updated: string;
  tags: string[];
  links: string[];
  history: HistoryEntry[];
  [key: string]: unknown;
}

export interface MemoryNote {
  /** Absolute path on disk */
  path: string;
  /** Path relative to the vault root */
  relPath: string;
  frontmatter: MemoryFrontmatter;
  body: string;
}

export interface ClassificationResult {
  category: string;
  type: string;
  /** Folder relative to the vault root, e.g. "01 - Me/Preferences" */
  folder: string;
  importance: Importance;
  tags: string[];
  confidence: number;
}

export interface SearchHit {
  note: MemoryNote;
  score: number;
  matchedOn: "keyword" | "semantic" | "title";
  snippet: string;
}

export interface AuditReport {
  duplicates: { a: string; b: string; similarity: number }[];
  brokenLinks: { from: string; target: string }[];
  emptyFolders: string[];
  orphanedNotes: string[];
  missingMetadata: { path: string; missing: string[] }[];
  outdated: { path: string; daysSinceUpdate: number }[];
}

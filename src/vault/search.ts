import { listMarkdownFiles } from "./fsUtils.js";
import { readNote } from "./frontmatter.js";
import type { MemoryNote, SearchHit } from "../types.js";

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "for", "is",
  "are", "was", "were", "be", "been", "being", "with", "as", "at", "by",
  "from", "that", "this", "it", "i", "my", "me", "you", "your", "we", "our",
  "he", "she", "they", "them", "his", "her", "their", "do", "does", "did",
  "have", "has", "had", "will", "would", "should", "could", "can", "about",
  "what", "were", "which", "who",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\[\[|\]\]/g, " ")
    .match(/[a-z0-9']+/g)
    ?.filter((t) => t.length > 1 && !STOPWORDS.has(t)) ?? [];
}

export function loadAllNotes(vaultPath: string): MemoryNote[] {
  return listMarkdownFiles(vaultPath).map((abs) => readNote(vaultPath, abs));
}

interface Doc {
  note: MemoryNote;
  tokens: string[];
  termFreq: Map<string, number>;
}

/** Builds a tiny in-memory TF-IDF index so we can do "semantic-ish" matching
 * without an external embeddings API: queries that share no exact keywords
 * with a note (but overlap on other significant terms in the corpus) can
 * still surface relevant results, and results are ranked rather than binary.
 */
class TfIdfIndex {
  private docs: Doc[] = [];
  private df = new Map<string, number>();

  constructor(notes: MemoryNote[]) {
    for (const note of notes) {
      const text = `${note.frontmatter.title} ${note.frontmatter.tags.join(" ")} ${note.body}`;
      const tokens = tokenize(text);
      const termFreq = new Map<string, number>();
      for (const t of tokens) termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
      for (const t of termFreq.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      this.docs.push({ note, tokens, termFreq });
    }
  }

  private idf(term: string): number {
    const n = this.docs.length || 1;
    const df = this.df.get(term) ?? 0;
    return Math.log((n + 1) / (df + 1)) + 1;
  }

  private vector(termFreq: Map<string, number>): Map<string, number> {
    const v = new Map<string, number>();
    for (const [term, tf] of termFreq) v.set(term, tf * this.idf(term));
    return v;
  }

  search(query: string, limit: number): { note: MemoryNote; score: number }[] {
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return [];
    const qTf = new Map<string, number>();
    for (const t of qTokens) qTf.set(t, (qTf.get(t) ?? 0) + 1);
    const qVec = this.vector(qTf);
    const qNorm = Math.sqrt([...qVec.values()].reduce((s, v) => s + v * v, 0)) || 1;

    const scored = this.docs.map((doc) => {
      const dVec = this.vector(doc.termFreq);
      const dNorm = Math.sqrt([...dVec.values()].reduce((s, v) => s + v * v, 0)) || 1;
      let dot = 0;
      for (const [term, qw] of qVec) {
        const dw = dVec.get(term);
        if (dw) dot += qw * dw;
      }
      const cosine = dot / (qNorm * dNorm);
      return { note: doc.note, score: cosine };
    });

    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

function snippetFor(note: MemoryNote, query: string): string {
  const body = note.body.replace(/\s+/g, " ").trim();
  const qTokens = tokenize(query);
  const lower = body.toLowerCase();
  for (const t of qTokens) {
    const idx = lower.indexOf(t);
    if (idx >= 0) {
      const start = Math.max(0, idx - 40);
      const end = Math.min(body.length, idx + 80);
      return `${start > 0 ? "..." : ""}${body.slice(start, end)}${end < body.length ? "..." : ""}`;
    }
  }
  return body.slice(0, 120) + (body.length > 120 ? "..." : "");
}

/**
 * Search the vault for notes relevant to `query`.
 * Combines exact keyword/title matching with TF-IDF cosine similarity so
 * queries that don't share exact phrasing with a note can still surface it
 * (spec section 14 - semantic search with keyword fallback).
 */
export function searchVault(vaultPath: string, query: string, limit = 8): SearchHit[] {
  const notes = loadAllNotes(vaultPath);
  if (notes.length === 0) return [];

  const qLower = query.toLowerCase();
  const hits = new Map<string, SearchHit>();

  // 1. Exact title matches always rank first.
  for (const note of notes) {
    if (note.frontmatter.title.toLowerCase().includes(qLower)) {
      hits.set(note.relPath, {
        note,
        score: 1.0,
        matchedOn: "title",
        snippet: snippetFor(note, query),
      });
    }
  }

  // 2. Exact keyword/body substring matches.
  const qTokens = tokenize(query);
  for (const note of notes) {
    if (hits.has(note.relPath)) continue;
    const bodyLower = note.body.toLowerCase();
    const tagsLower = note.frontmatter.tags.join(" ").toLowerCase();
    const matchedTokens = qTokens.filter(
      (t) => bodyLower.includes(t) || tagsLower.includes(t),
    );
    // Require at least 2 shared significant words for the "exact keyword"
    // tier - a single common word (e.g. "favorite" also appearing in an
    // unrelated note's boilerplate) shouldn't count as a strong match.
    // Single-word overlaps still surface via the TF-IDF tier below, just
    // ranked lower.
    if (matchedTokens.length >= 2 || (qTokens.length === 1 && matchedTokens.length === 1)) {
      hits.set(note.relPath, {
        note,
        score: 0.6 + 0.1 * matchedTokens.length,
        matchedOn: "keyword",
        snippet: snippetFor(note, query),
      });
    }
  }

  // 3. TF-IDF semantic similarity fills in the rest / re-ranks ties.
  const index = new TfIdfIndex(notes);
  for (const { note, score } of index.search(query, limit * 2)) {
    if (hits.has(note.relPath)) continue;
    if (score < 0.05) continue;
    hits.set(note.relPath, {
      note,
      score,
      matchedOn: "semantic",
      snippet: snippetFor(note, query),
    });
  }

  return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Cosine similarity between two note bodies, used for duplicate detection in audit.ts. */
export function similarity(a: MemoryNote, b: MemoryNote): number {
  const index = new TfIdfIndex([a, b]);
  const results = index.search(`${a.frontmatter.title} ${a.body}`, 2);
  const match = results.find((r) => r.note.relPath === b.relPath);
  return match?.score ?? 0;
}

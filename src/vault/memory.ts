import fs from "node:fs";
import path from "node:path";
import type {
  ClassificationResult,
  HistoryEntry,
  Importance,
  MemoryFrontmatter,
  MemoryNote,
  MemoryStatus,
} from "../types.js";
import { readNote, writeNote } from "./frontmatter.js";
import { ensureUniquePath, toRelPath } from "./fsUtils.js";
import { searchVault, loadAllNotes } from "./search.js";
import { logOperation } from "./logger.js";
import { classifyText } from "./classify.js";
import { auditVault } from "./audit.js";
import type { AuditReport } from "../types.js";
import { ensureVaultStructure } from "./structure.js";

function nowIso(): string {
  return new Date().toISOString();
}

function absFromRel(vaultPath: string, relPath: string): string {
  return path.join(vaultPath, relPath);
}

// ---------------------------------------------------------------------------
// create_memory
// ---------------------------------------------------------------------------

export interface CreateMemoryInput {
  title: string;
  content: string;
  category: string;
  folder: string;
  type: string;
  importance: Importance;
  status: MemoryStatus;
  tags?: string[];
  links?: string[];
}

export function createMemory(vaultPath: string, input: CreateMemoryInput): MemoryNote {
  const absPath = ensureUniquePath(vaultPath, input.folder, input.title);
  const history: HistoryEntry[] = [{ date: nowIso(), change: `Created: ${input.title}` }];
  const frontmatter: MemoryFrontmatter = {
    title: input.title,
    category: input.category,
    type: input.type,
    importance: input.importance,
    status: input.status,
    created: nowIso(),
    updated: nowIso(),
    tags: input.tags ?? [],
    links: (input.links ?? []).map((l) => (l.startsWith("[[") ? l : `[[${l}]]`)),
    history,
  };
  const note: MemoryNote = {
    path: absPath,
    relPath: toRelPath(vaultPath, absPath),
    frontmatter,
    body: input.content.trim(),
  };
  writeNote(note);
  logOperation(vaultPath, "Created memory", `"${input.title}" -> ${note.relPath}`);
  return note;
}

// ---------------------------------------------------------------------------
// update_memory
// ---------------------------------------------------------------------------

export interface UpdateMemoryInput {
  relPath: string;
  addContent?: string;
  replaceContent?: string;
  changeDescription: string;
  setStatus?: MemoryStatus;
  setImportance?: Importance;
  addTags?: string[];
  addLinks?: string[];
}

export function updateMemory(vaultPath: string, input: UpdateMemoryInput): MemoryNote {
  const absPath = absFromRel(vaultPath, input.relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`No memory note found at ${input.relPath}`);
  }
  const note = readNote(vaultPath, absPath);

  if (input.replaceContent !== undefined) {
    note.body = input.replaceContent.trim();
  } else if (input.addContent) {
    note.body = `${note.body}\n\n${input.addContent.trim()}`.trim();
  }

  if (input.setStatus) note.frontmatter.status = input.setStatus;
  if (input.setImportance) note.frontmatter.importance = input.setImportance;
  if (input.addTags) {
    note.frontmatter.tags = [...new Set([...note.frontmatter.tags, ...input.addTags])];
  }
  if (input.addLinks) {
    const formatted = input.addLinks.map((l) => (l.startsWith("[[") ? l : `[[${l}]]`));
    note.frontmatter.links = [...new Set([...note.frontmatter.links, ...formatted])];
  }

  note.frontmatter.updated = nowIso();
  note.frontmatter.history = [
    ...note.frontmatter.history,
    { date: nowIso(), change: input.changeDescription },
  ];

  writeNote(note);
  logOperation(vaultPath, "Updated memory", `"${note.frontmatter.title}" — ${input.changeDescription}`);
  return note;
}

// ---------------------------------------------------------------------------
// search / recall / find_related
// ---------------------------------------------------------------------------

export function searchMemory(vaultPath: string, query: string, limit = 8) {
  return searchVault(vaultPath, query, limit);
}

export interface RecallResult {
  relPath: string;
  title: string;
  category: string;
  importance: Importance;
  score: number;
  content: string;
}

/** Search + return enough body content for an agent to actually answer from. */
export function recall(vaultPath: string, query: string, limit = 5): RecallResult[] {
  return searchVault(vaultPath, query, limit).map((hit) => ({
    relPath: hit.note.relPath,
    title: hit.note.frontmatter.title,
    category: hit.note.frontmatter.category,
    importance: hit.note.frontmatter.importance,
    score: hit.score,
    content: hit.note.body.slice(0, 800),
  }));
}

export function findRelatedMemory(vaultPath: string, query: string, limit = 5) {
  return searchVault(vaultPath, query, limit).map((hit) => ({
    relPath: hit.note.relPath,
    title: hit.note.frontmatter.title,
    score: hit.score,
    matchedOn: hit.matchedOn,
  }));
}

// ---------------------------------------------------------------------------
// link_memory
// ---------------------------------------------------------------------------

export function linkMemory(
  vaultPath: string,
  relPathA: string,
  relPathB: string,
  bidirectional = true,
): { a: MemoryNote; b: MemoryNote } {
  const addRelatedLink = (from: string, to: string): MemoryNote => {
    const abs = absFromRel(vaultPath, from);
    const note = readNote(vaultPath, abs);
    const toTitle = readNote(vaultPath, absFromRel(vaultPath, to)).frontmatter.title;
    const wikilink = `[[${toTitle}]]`;
    if (!note.frontmatter.links.includes(wikilink)) {
      note.frontmatter.links = [...note.frontmatter.links, wikilink];
    }
    if (!note.body.includes(wikilink)) {
      const hasRelatedSection = /^## Related$/m.test(note.body);
      note.body = hasRelatedSection
        ? note.body.replace(/^## Related$/m, `## Related\n- ${wikilink}`)
        : `${note.body}\n\n## Related\n- ${wikilink}`;
    }
    note.frontmatter.updated = nowIso();
    writeNote(note);
    return note;
  };

  const a = addRelatedLink(relPathA, relPathB);
  const b = bidirectional ? addRelatedLink(relPathB, relPathA) : readNote(vaultPath, absFromRel(vaultPath, relPathB));
  logOperation(vaultPath, "Linked memory", `"${a.frontmatter.title}" <-> "${b.frontmatter.title}"`);
  return { a, b };
}

// ---------------------------------------------------------------------------
// forget_memory (archive, never hard-delete important data silently)
// ---------------------------------------------------------------------------

export function forgetMemory(vaultPath: string, relPath: string, reason: string): MemoryNote {
  const absPath = absFromRel(vaultPath, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`No memory note found at ${relPath}`);
  }
  const note = readNote(vaultPath, absPath);
  const archiveDir = path.join(vaultPath, "10 - Archive");
  fs.mkdirSync(archiveDir, { recursive: true });
  let destAbs = path.join(archiveDir, path.basename(absPath));
  let n = 2;
  while (fs.existsSync(destAbs)) {
    destAbs = path.join(archiveDir, `${path.basename(absPath, ".md")} (${n}).md`);
    n += 1;
  }
  note.frontmatter.status = "temporary";
  note.frontmatter.updated = nowIso();
  note.frontmatter.history = [...note.frontmatter.history, { date: nowIso(), change: `Archived: ${reason}` }];
  note.path = destAbs;
  note.relPath = toRelPath(vaultPath, destAbs);
  writeNote(note);
  fs.unlinkSync(absPath);
  logOperation(vaultPath, "Archived memory", `"${note.frontmatter.title}" — ${reason}`);
  return note;
}

// ---------------------------------------------------------------------------
// summarize_memory / organize_vault / audit_memory
// ---------------------------------------------------------------------------

export function summarizeMemory(vaultPath: string, relPath: string, maxChars = 280): string {
  const note = readNote(vaultPath, absFromRel(vaultPath, relPath));
  const text = note.body.replace(/\s+/g, " ").trim();
  return text.length > maxChars ? `${text.slice(0, maxChars)}...` : text;
}

export function organizeVault(vaultPath: string): { createdFolders: string[]; audit: AuditReport } {
  const { created } = ensureVaultStructure(vaultPath);
  const audit = auditVault(vaultPath);
  if (created.length > 0) {
    logOperation(vaultPath, "Organized vault", `created folders: ${created.join(", ")}`);
  }
  return { createdFolders: created, audit };
}

export const auditMemory = auditVault;

// ---------------------------------------------------------------------------
// Deterministic remember() pipeline for non-LLM (CLI) use.
// Follows the conversation -> classify -> search -> create/update -> link ->
// log pipeline from spec section 15, using the heuristic classifier since
// no LLM is in the loop here.
// ---------------------------------------------------------------------------

export interface RememberResult {
  action: "created" | "updated";
  note: MemoryNote;
  classification: ClassificationResult;
  relatedNotes: string[];
}

const DEDUPE_TITLE_THRESHOLD = 0.99; // exact-ish title match only, for safety
const RELATE_THRESHOLD = 0.2;

export function rememberText(vaultPath: string, text: string): RememberResult {
  const classification = classifyText(text);
  const allNotes = loadAllNotes(vaultPath);

  const titleGuess = deriveTitleFromText(text);
  const existingByTitle = allNotes.find(
    (n) => n.frontmatter.title.toLowerCase() === titleGuess.toLowerCase(),
  );

  const related = searchVault(vaultPath, text, 5).filter((h) => h.score >= RELATE_THRESHOLD);

  let note: MemoryNote;
  let action: "created" | "updated";

  if (existingByTitle) {
    note = updateMemory(vaultPath, {
      relPath: existingByTitle.relPath,
      addContent: text.trim(),
      changeDescription: `Updated from new conversation: "${text.trim().slice(0, 80)}"`,
    });
    action = "updated";
  } else {
    note = createMemory(vaultPath, {
      title: titleGuess,
      content: text.trim(),
      category: classification.category,
      folder: classification.folder,
      type: classification.type,
      importance: classification.importance,
      status: "user-provided",
      tags: classification.tags,
    });
    action = "created";
  }

  const relatedNotes: string[] = [];
  for (const hit of related) {
    if (hit.note.relPath === note.relPath) continue;
    if (hit.note.frontmatter.type === "Profile") continue; // hub note, not a specific topic
    if (hit.score < 0.5) continue;
    linkMemory(vaultPath, note.relPath, hit.note.relPath);
    relatedNotes.push(hit.note.relPath);
  }

  return { action, note, classification, relatedNotes };
}

function deriveTitleFromText(text: string): string {
  let t = text.trim().replace(/\.$/, "");

  const favMatch = t.match(/my favorite (.+?) is (.+)/i);
  if (favMatch) return `Favorite ${favMatch[1].trim()}`;

  const prefixes = [
    /^remember,?\s*/i,
    /^remember that\s*/i,
    /^i want to\s*/i,
    /^i'?d like to\s*/i,
    /^i plan to\s*/i,
    /^i'?m trying to\s*/i,
    /^i hope to\s*/i,
    /^my goal is to\s*/i,
  ];
  for (const p of prefixes) t = t.replace(p, "");

  const words = t.split(/\s+/).filter(Boolean);
  const title = words.slice(0, 8).join(" ");
  const capitalized = title.charAt(0).toUpperCase() + title.slice(1);
  return capitalized.length > 0 ? capitalized : "Untitled Note";
}

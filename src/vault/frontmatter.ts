import fs from "node:fs";
import matter from "gray-matter";
import type { MemoryFrontmatter, MemoryNote } from "../types.js";
import { toRelPath } from "./fsUtils.js";

const DEFAULTS: Pick<MemoryFrontmatter, "tags" | "links" | "history"> = {
  tags: [],
  links: [],
  history: [],
};

export function readNote(vaultPath: string, absPath: string): MemoryNote {
  const raw = fs.readFileSync(absPath, "utf8");
  const parsed = matter(raw);
  const fm = parsed.data as Partial<MemoryFrontmatter>;
  const frontmatter: MemoryFrontmatter = {
    title: fm.title ?? "Untitled Note",
    category: fm.category ?? "Uncategorized",
    type: fm.type ?? "Note",
    importance: (fm.importance as MemoryFrontmatter["importance"]) ?? "NORMAL",
    status: (fm.status as MemoryFrontmatter["status"]) ?? "unknown",
    created: fm.created ?? new Date(0).toISOString(),
    updated: fm.updated ?? fm.created ?? new Date(0).toISOString(),
    tags: fm.tags ?? DEFAULTS.tags,
    links: fm.links ?? DEFAULTS.links,
    history: fm.history ?? DEFAULTS.history,
    ...fm,
  };
  return {
    path: absPath,
    relPath: toRelPath(vaultPath, absPath),
    frontmatter,
    body: parsed.content.trim(),
  };
}

export function writeNote(note: MemoryNote): void {
  const out = matter.stringify(`\n${note.body}\n`, note.frontmatter as Record<string, unknown>);
  fs.writeFileSync(note.path, out, "utf8");
}

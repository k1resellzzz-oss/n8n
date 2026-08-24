import fs from "node:fs";
import path from "node:path";

// Operational logs (spec section 18) are append-only chronological records,
// not memory notes - they must not appear in search/recall/audit results.
const EXCLUDED_DIRS = new Set(["00 - JARVIS/Logs"]);

export function listMarkdownFiles(vaultPath: string): string[] {
  const results: string[] = [];
  function walk(dir: string, rel: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(relPath)) continue;
        walk(full, relPath);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        results.push(full);
      }
    }
  }
  walk(vaultPath, "");
  return results;
}

/** Turn a note title into a filesystem-safe filename (without extension). */
export function slugifyTitle(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : "Untitled Note";
}

export function toRelPath(vaultPath: string, absPath: string): string {
  return path.relative(vaultPath, absPath).split(path.sep).join("/");
}

export function ensureUniquePath(vaultPath: string, folderRel: string, title: string): string {
  const base = slugifyTitle(title);
  const dir = path.join(vaultPath, folderRel);
  fs.mkdirSync(dir, { recursive: true });
  let candidate = path.join(dir, `${base}.md`);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${n}).md`);
    n += 1;
  }
  return candidate;
}

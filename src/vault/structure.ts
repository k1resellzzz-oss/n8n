import fs from "node:fs";
import path from "node:path";

/**
 * Starting Obsidian vault architecture (spec section 3).
 * JARVIS may create additional folders at runtime when a new note
 * genuinely doesn't fit an existing category - see classify.ts.
 */
export const DEFAULT_STRUCTURE: string[] = [
  "00 - JARVIS/Core",
  "00 - JARVIS/Instructions",
  "00 - JARVIS/Memory",
  "00 - JARVIS/Logs",
  "00 - JARVIS/System",
  "00 - JARVIS/Summaries",
  "01 - Me/Profile",
  "01 - Me/Preferences",
  "01 - Me/Goals",
  "01 - Me/Routines",
  "01 - Me/Interests",
  "01 - Me/Important People",
  "01 - Me/School",
  "01 - Me/Sports",
  "01 - Me/Life",
  "02 - Projects",
  "03 - Business",
  "04 - Knowledge",
  "05 - Research",
  "06 - Ideas",
  "07 - Tasks",
  "08 - Plans",
  "09 - Conversations",
  "10 - Archive",
];

export function ensureVaultStructure(vaultPath: string): { created: string[] } {
  const created: string[] = [];
  for (const rel of DEFAULT_STRUCTURE) {
    const full = path.join(vaultPath, rel);
    if (!fs.existsSync(full)) {
      fs.mkdirSync(full, { recursive: true });
      created.push(rel);
    }
  }
  return { created };
}

/** List every folder that currently exists under the vault root (relative paths). */
export function listAllFolders(vaultPath: string): string[] {
  const results: string[] = [];
  function walk(dir: string, rel: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".")) continue;
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      results.push(relPath);
      walk(path.join(dir, entry.name), relPath);
    }
  }
  walk(vaultPath, "");
  return results;
}

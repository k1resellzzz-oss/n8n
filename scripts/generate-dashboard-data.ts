#!/usr/bin/env tsx
// Generates a JSON snapshot of the vault for the JARVIS HUD dashboard
// (see dashboard/). Artifacts run sandboxed with no filesystem access, so
// the dashboard reads a baked snapshot rather than the live vault - rerun
// this whenever you want the dashboard to reflect the vault's current state.
import fs from "node:fs";
import path from "node:path";
import { loadAllNotes } from "../src/vault/search.js";
import { auditVault } from "../src/vault/audit.js";
import { listAllFolders } from "../src/vault/structure.js";

const vaultPath = path.resolve(process.argv[2] || "vault");
const notes = loadAllNotes(vaultPath);
const audit = auditVault(vaultPath);
const allFolders = listAllFolders(vaultPath).filter((f) => f !== "00 - JARVIS/Logs" && !f.startsWith("00 - JARVIS/Logs/"));

function topFolder(relPath: string): string {
  return relPath.split("/")[0];
}

const byTopFolder = new Map<string, number>();
for (const n of notes) {
  const key = topFolder(n.relPath);
  byTopFolder.set(key, (byTopFolder.get(key) ?? 0) + 1);
}
const TOP_FOLDER_ORDER = [
  "00 - JARVIS", "01 - Me", "02 - Projects", "03 - Business", "04 - Knowledge",
  "05 - Research", "06 - Ideas", "07 - Tasks", "08 - Plans", "09 - Conversations",
  "10 - Archive",
];
const byCategory = TOP_FOLDER_ORDER.map((f) => ({ folder: f, count: byTopFolder.get(f) ?? 0 }));

const IMPORTANCE_ORDER = ["CRITICAL", "IMPORTANT", "NORMAL", "TEMPORARY", "CONVERSATIONAL"];
const byImportanceMap = new Map<string, number>();
for (const n of notes) {
  byImportanceMap.set(n.frontmatter.importance, (byImportanceMap.get(n.frontmatter.importance) ?? 0) + 1);
}
const byImportance = IMPORTANCE_ORDER.map((i) => ({ importance: i, count: byImportanceMap.get(i) ?? 0 }));

// Parse recent log lines from 00 - JARVIS/Logs/*.md: "- **<iso date>** — Action: details"
const logsDir = path.join(vaultPath, "00 - JARVIS/Logs");
type LogEntry = { date: string; action: string; details: string };
let recentLogs: LogEntry[] = [];
if (fs.existsSync(logsDir)) {
  const files = fs.readdirSync(logsDir).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const text = fs.readFileSync(path.join(logsDir, file), "utf8");
    const lineRe = /^- \*\*(.+?)\*\* — (.+?): (.+)$/gm;
    let m: RegExpExecArray | null;
    while ((m = lineRe.exec(text))) {
      recentLogs.push({ date: m[1], action: m[2], details: m[3] });
    }
  }
  recentLogs.sort((a, b) => (a.date < b.date ? 1 : -1));
  recentLogs = recentLogs.slice(0, 12);
}

const emptyFolderCount = allFolders.filter((f) => audit.emptyFolders.includes(f)).length;
const issueCount =
  audit.duplicates.length + audit.brokenLinks.length + audit.missingMetadata.length + audit.outdated.length;
const healthScore = notes.length === 0 ? 100 : Math.max(0, Math.round(100 - (issueCount / Math.max(notes.length, 1)) * 100));

const snapshot = {
  generatedAt: new Date().toISOString(),
  vaultPath,
  totalNotes: notes.length,
  totalFolders: allFolders.length,
  emptyFolders: emptyFolderCount,
  byCategory,
  byImportance,
  recentLogs,
  audit: {
    duplicates: audit.duplicates.length,
    brokenLinks: audit.brokenLinks.length,
    orphanedNotes: audit.orphanedNotes.length,
    missingMetadata: audit.missingMetadata.length,
    outdated: audit.outdated.length,
  },
  healthScore,
  notes: notes
    .map((n) => ({
      title: n.frontmatter.title,
      category: n.frontmatter.category,
      type: n.frontmatter.type,
      importance: n.frontmatter.importance,
      status: n.frontmatter.status,
      folder: topFolder(n.relPath),
      updated: n.frontmatter.updated,
    }))
    .sort((a, b) => (a.updated < b.updated ? 1 : -1)),
};

process.stdout.write(JSON.stringify(snapshot, null, 2));

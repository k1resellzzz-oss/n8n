import fs from "node:fs";
import path from "node:path";
import type { AuditReport } from "../types.js";
import { loadAllNotes, similarity } from "./search.js";
import { listAllFolders } from "./structure.js";

const REQUIRED_FIELDS = ["title", "category", "type", "importance", "status", "created"];
const DUPLICATE_THRESHOLD = 0.82;
const OUTDATED_DAYS = 180;

const WIKILINK_RE = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;

/**
 * Audits the vault for the health issues listed in spec section 23.
 * Never deletes or modifies anything - read-only report.
 */
export function auditVault(vaultPath: string): AuditReport {
  const notes = loadAllNotes(vaultPath);
  const titleToNote = new Map(notes.map((n) => [n.frontmatter.title.toLowerCase(), n]));

  const report: AuditReport = {
    duplicates: [],
    brokenLinks: [],
    emptyFolders: [],
    orphanedNotes: [],
    missingMetadata: [],
    outdated: [],
  };

  // Duplicates: pairwise TF-IDF similarity above threshold.
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const sim = similarity(notes[i], notes[j]);
      if (sim >= DUPLICATE_THRESHOLD) {
        report.duplicates.push({ a: notes[i].relPath, b: notes[j].relPath, similarity: sim });
      }
    }
  }

  // Broken links + orphan tracking.
  const linkedTo = new Set<string>();
  const linksFrom = new Map<string, number>();
  for (const note of notes) {
    const text = `${note.body} ${note.frontmatter.links.join(" ")}`;
    const found = [...text.matchAll(WIKILINK_RE)].map((m) => m[1].trim().toLowerCase());
    linksFrom.set(note.relPath, found.length);
    for (const target of found) {
      if (titleToNote.has(target)) {
        linkedTo.add(target);
      } else {
        report.brokenLinks.push({ from: note.relPath, target });
      }
    }
  }
  for (const note of notes) {
    const hasIncoming = linkedTo.has(note.frontmatter.title.toLowerCase());
    const hasOutgoing = (linksFrom.get(note.relPath) ?? 0) > 0;
    if (!hasIncoming && !hasOutgoing) {
      report.orphanedNotes.push(note.relPath);
    }
  }

  // Missing metadata.
  for (const note of notes) {
    const missing = REQUIRED_FIELDS.filter((f) => {
      const v = (note.frontmatter as Record<string, unknown>)[f];
      return v === undefined || v === null || v === "";
    });
    if (missing.length > 0) {
      report.missingMetadata.push({ path: note.relPath, missing });
    }
  }

  // Outdated (only IMPORTANT/CRITICAL notes matter for staleness).
  const now = Date.now();
  for (const note of notes) {
    if (note.frontmatter.importance !== "CRITICAL" && note.frontmatter.importance !== "IMPORTANT") {
      continue;
    }
    const updated = Date.parse(note.frontmatter.updated);
    if (Number.isNaN(updated)) continue;
    const days = Math.floor((now - updated) / (1000 * 60 * 60 * 24));
    if (days >= OUTDATED_DAYS) {
      report.outdated.push({ path: note.relPath, daysSinceUpdate: days });
    }
  }

  // Empty folders.
  for (const folder of listAllFolders(vaultPath)) {
    const full = path.join(vaultPath, folder);
    const entries = fs.readdirSync(full, { withFileTypes: true }).filter((e) => !e.name.startsWith("."));
    if (entries.length === 0) {
      report.emptyFolders.push(folder);
    }
  }

  return report;
}

export function formatAuditReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`Duplicates: ${report.duplicates.length}`);
  for (const d of report.duplicates) {
    lines.push(`  - "${d.a}" ~ "${d.b}" (similarity ${d.similarity.toFixed(2)})`);
  }
  lines.push(`Broken links: ${report.brokenLinks.length}`);
  for (const b of report.brokenLinks) lines.push(`  - ${b.from} -> [[${b.target}]] (missing)`);
  lines.push(`Orphaned notes: ${report.orphanedNotes.length}`);
  for (const o of report.orphanedNotes) lines.push(`  - ${o}`);
  lines.push(`Notes missing metadata: ${report.missingMetadata.length}`);
  for (const m of report.missingMetadata) lines.push(`  - ${m.path}: missing ${m.missing.join(", ")}`);
  lines.push(`Outdated important notes: ${report.outdated.length}`);
  for (const o of report.outdated) lines.push(`  - ${o.path} (${o.daysSinceUpdate} days)`);
  lines.push(`Empty folders: ${report.emptyFolders.length}`);
  for (const e of report.emptyFolders) lines.push(`  - ${e}`);
  return lines.join("\n");
}

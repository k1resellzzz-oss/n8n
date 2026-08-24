#!/usr/bin/env node
try {
  process.loadEnvFile(); // loads ./.env if present; silently no-ops otherwise
} catch {
  // no .env file - fine, config falls back to already-set env vars
}
import { getVaultPath } from "./config.js";
import { ensureVaultStructure } from "./vault/structure.js";
import { ensureAboutMeProfile } from "./vault/profile.js";
import { rememberText, recall, searchMemory, forgetMemory, findRelatedMemory } from "./vault/memory.js";
import { auditVault, formatAuditReport } from "./vault/audit.js";

function usage(): void {
  console.log(`JARVIS - Obsidian-backed memory CLI

Usage:
  jarvis init                     Create the vault structure + About Me profile
  jarvis remember "<text>"        Classify, dedupe, save/update a memory
  jarvis recall "<query>"         Search the vault and print matching content
  jarvis search "<query>"         Search the vault, print ranked hits
  jarvis related "<query>"        Find notes related to a topic
  jarvis forget "<relPath>" "<reason>"   Archive a note (never hard-deletes)
  jarvis audit                    Run a vault health audit
  jarvis chat                     Start an interactive Claude-powered JARVIS chat
  jarvis serve [port]             Start the talk-to-JARVIS web page (mic in, voice out; default port 4317)

Vault location: $JARVIS_VAULT_PATH (currently: ${getVaultPath()})`);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  const vaultPath = getVaultPath();

  switch (cmd) {
    case "init": {
      const { created } = ensureVaultStructure(vaultPath);
      ensureAboutMeProfile(vaultPath);
      console.log(`Vault ready at ${vaultPath}`);
      console.log(created.length > 0 ? `Created folders:\n  ${created.join("\n  ")}` : "Structure already existed.");
      break;
    }
    case "remember": {
      const text = rest.join(" ");
      if (!text) return usage();
      const result = rememberText(vaultPath, text);
      console.log(`[${result.action}] ${result.note.relPath}`);
      console.log(`  category=${result.classification.category} type=${result.classification.type} importance=${result.classification.importance}`);
      if (result.relatedNotes.length > 0) {
        console.log(`  linked to: ${result.relatedNotes.join(", ")}`);
      }
      break;
    }
    case "recall": {
      const query = rest.join(" ");
      if (!query) return usage();
      const results = recall(vaultPath, query);
      if (results.length === 0) {
        console.log("Nothing found in memory for that.");
        break;
      }
      for (const r of results) {
        console.log(`\n## ${r.title}  (${r.relPath}, score ${r.score.toFixed(2)})`);
        console.log(r.content);
      }
      break;
    }
    case "search": {
      const query = rest.join(" ");
      if (!query) return usage();
      const hits = searchMemory(vaultPath, query);
      for (const h of hits) {
        console.log(`${h.score.toFixed(2)}  [${h.matchedOn}]  ${h.note.relPath} — ${h.snippet}`);
      }
      if (hits.length === 0) console.log("No matches.");
      break;
    }
    case "related": {
      const query = rest.join(" ");
      if (!query) return usage();
      const hits = findRelatedMemory(vaultPath, query);
      for (const h of hits) console.log(`${h.score.toFixed(2)}  ${h.relPath} — ${h.title}`);
      if (hits.length === 0) console.log("No related notes.");
      break;
    }
    case "forget": {
      const [relPath, ...reasonParts] = rest;
      if (!relPath) return usage();
      const note = forgetMemory(vaultPath, relPath, reasonParts.join(" ") || "User requested forget");
      console.log(`Archived -> ${note.relPath}`);
      break;
    }
    case "audit": {
      const report = auditVault(vaultPath);
      console.log(formatAuditReport(report));
      break;
    }
    case "chat": {
      const { runChat } = await import("./agent/chat.js");
      await runChat();
      break;
    }
    case "serve": {
      const { startServer } = await import("./server.js");
      const port = rest[0] ? Number(rest[0]) : undefined;
      await startServer(port);
      break;
    }
    default:
      usage();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

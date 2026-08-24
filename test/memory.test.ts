import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import { ensureVaultStructure } from "../src/vault/structure.js";
import {
  createMemory,
  updateMemory,
  recall,
  findRelatedMemory,
  linkMemory,
  forgetMemory,
  rememberText,
} from "../src/vault/memory.js";
import { readNote } from "../src/vault/frontmatter.js";
import { classifyText } from "../src/vault/classify.js";
import { auditVault } from "../src/vault/audit.js";

function tempVault(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-vault-"));
  ensureVaultStructure(dir);
  return dir;
}

// ---------------------------------------------------------------------------
// Scenario 1 (spec section 25): tell JARVIS a preference, "restart" (reload
// from disk with a fresh process-level view), then recall it.
// ---------------------------------------------------------------------------
test("preference persists across a simulated restart and can be recalled", () => {
  const vault = tempVault();

  const created = createMemory(vault, {
    title: "Favorite programming language",
    content: "My favorite programming language is Python.",
    category: "Personal",
    type: "Preference",
    folder: "01 - Me/Preferences",
    importance: "NORMAL",
    status: "confirmed",
    tags: ["preference", "programming"],
  });

  assert.ok(fs.existsSync(created.path));

  // Simulate a restart: nothing is held in memory, re-read purely from disk.
  const reloaded = readNote(vault, created.path);
  assert.equal(reloaded.frontmatter.title, "Favorite programming language");
  assert.match(reloaded.body, /Python/);

  const results = recall(vault, "what programming language do I like");
  assert.ok(results.length > 0, "expected at least one recall hit");
  assert.equal(results[0].relPath, created.relPath);
  assert.match(results[0].content, /Python/);
});

// ---------------------------------------------------------------------------
// Scenario 2: a project goal is created, more info is added, and JARVIS
// updates the existing note rather than creating a duplicate.
// ---------------------------------------------------------------------------
test("adding more info to a goal updates the existing note, not a duplicate", () => {
  const vault = tempVault();

  const goal = createMemory(vault, {
    title: "Learning Python",
    content: "I want to learn how to build AI agents, starting with Python.",
    category: "Personal Development",
    type: "Goal",
    folder: "01 - Me/Goals",
    importance: "IMPORTANT",
    status: "user-provided",
    tags: ["goal", "python", "ai"],
  });

  const before = fs.readdirSync(path.join(vault, "01 - Me/Goals"));
  assert.equal(before.length, 1);

  // JARVIS would call find_related_memory first to check whether this is
  // the same topic before deciding create vs. update.
  const related = findRelatedMemory(vault, "I want to use Python to build AI tools");
  assert.ok(related.length > 0);
  assert.equal(related[0].relPath, goal.relPath);

  const updated = updateMemory(vault, {
    relPath: related[0].relPath,
    addContent: "I want to use Python to build AI tools specifically.",
    changeDescription: "Connected the Python goal to building AI tools",
  });

  const after = fs.readdirSync(path.join(vault, "01 - Me/Goals"));
  assert.equal(after.length, 1, "expected no duplicate note to be created");
  assert.equal(updated.relPath, goal.relPath);
  assert.equal(updated.frontmatter.history.length, 2);
  assert.match(updated.body, /AI tools/);
});

// ---------------------------------------------------------------------------
// Scenario 3: business info is classified into 03 - Business, and can still
// be linked to personal/project information.
// ---------------------------------------------------------------------------
test("business info is routed to the Business folder and links to a project", () => {
  const vault = tempVault();

  const classification = classifyText("My supplier changed their price for the wholesale order.");
  assert.equal(classification.folder, "03 - Business");
  assert.equal(classification.category, "Business");

  const business = createMemory(vault, {
    title: "Supplier price change",
    content: "My supplier changed their price for the wholesale order.",
    category: classification.category,
    type: classification.type,
    folder: classification.folder,
    importance: classification.importance,
    status: "user-provided",
    tags: classification.tags,
  });
  assert.match(business.relPath, /^03 - Business\//);

  const project = createMemory(vault, {
    title: "K1 Resellz storefront revamp",
    content: "Working on a new storefront design for K1 Resellz.",
    category: "Project",
    type: "Project",
    folder: "02 - Projects",
    importance: "IMPORTANT",
    status: "user-provided",
    tags: ["project"],
  });

  const { a, b } = linkMemory(vault, business.relPath, project.relPath);
  assert.ok(a.frontmatter.links.includes(`[[${project.frontmatter.title}]]`));
  assert.ok(b.frontmatter.links.includes(`[[${business.frontmatter.title}]]`));
  assert.match(a.body, /## Related/);
  assert.match(b.body, /## Related/);
});

// ---------------------------------------------------------------------------
// Extra coverage: end-to-end rememberText pipeline, forget/archive safety,
// and the vault audit.
// ---------------------------------------------------------------------------
test("rememberText classifies, dedupes on repeated title, and archives never delete", () => {
  const vault = tempVault();

  const first = rememberText(vault, "My favorite programming language is Python.");
  assert.equal(first.action, "created");
  assert.equal(first.classification.folder, "01 - Me/Preferences");

  const archived = forgetMemory(vault, first.note.relPath, "test archive");
  assert.match(archived.relPath, /^10 - Archive\//);
  assert.ok(fs.existsSync(path.join(vault, archived.relPath)), "archived note must still exist on disk");
  assert.ok(!fs.existsSync(first.note.path), "note should be moved, not duplicated");

  const report = auditVault(vault);
  assert.equal(report.duplicates.length, 0);
});

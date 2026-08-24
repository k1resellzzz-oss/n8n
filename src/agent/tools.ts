import { z } from "zod/v4";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  createMemory,
  findRelatedMemory,
  forgetMemory,
  linkMemory,
  organizeVault,
  recall,
  searchMemory,
  summarizeMemory,
  updateMemory,
} from "../vault/memory.js";
import { listAllFolders } from "../vault/structure.js";
import { formatAuditReport } from "../vault/audit.js";

const IMPORTANCE = z.enum(["CRITICAL", "IMPORTANT", "NORMAL", "TEMPORARY", "CONVERSATIONAL"]);
const STATUS = z.enum(["confirmed", "user-provided", "updated", "temporary", "inferred", "unknown"]);

/** Builds the JARVIS memory tool set, bound to one vault. */
export function buildTools(vaultPath: string) {
  const search_memory = betaZodTool({
    name: "search_memory",
    description:
      "Search the Obsidian vault for notes relevant to a query. Combines exact keyword " +
      "matching with semantic (TF-IDF) similarity, so it can find related notes even when " +
      "the query doesn't share exact wording with the note. ALWAYS call this (or " +
      "find_related_memory) before create_memory to avoid creating duplicate notes.",
    inputSchema: z.object({
      query: z.string().describe("What to search for"),
      limit: z.number().int().min(1).max(20).optional(),
    }),
    run: async (input) => {
      const hits = searchMemory(vaultPath, input.query, input.limit ?? 8);
      return JSON.stringify(
        hits.map((h) => ({
          relPath: h.note.relPath,
          title: h.note.frontmatter.title,
          category: h.note.frontmatter.category,
          type: h.note.frontmatter.type,
          importance: h.note.frontmatter.importance,
          score: Number(h.score.toFixed(3)),
          matchedOn: h.matchedOn,
          snippet: h.snippet,
        })),
      );
    },
  });

  const recall_memory = betaZodTool({
    name: "recall_memory",
    description:
      "Search the vault and return full note content (not just snippets) so you can answer " +
      "a question from what's actually stored, e.g. 'what were we working on with my AI?'.",
    inputSchema: z.object({
      query: z.string(),
      limit: z.number().int().min(1).max(10).optional(),
    }),
    run: async (input) => JSON.stringify(recall(vaultPath, input.query, input.limit ?? 5)),
  });

  const find_related_memory = betaZodTool({
    name: "find_related_memory",
    description:
      "Lightweight related-notes lookup: returns candidate notes (path, title, score) that " +
      "might be the same topic as new information you're about to save. Use this before " +
      "deciding whether to create_memory (new topic) or update_memory (existing topic).",
    inputSchema: z.object({
      query: z.string(),
      limit: z.number().int().min(1).max(10).optional(),
    }),
    run: async (input) => JSON.stringify(findRelatedMemory(vaultPath, input.query, input.limit ?? 5)),
  });

  const list_vault_folders = betaZodTool({
    name: "list_vault_folders",
    description:
      "List every folder that currently exists in the vault, so you can decide whether new " +
      "information fits an existing folder before creating a new one.",
    inputSchema: z.object({}),
    run: async () => JSON.stringify(listAllFolders(vaultPath).sort()),
  });

  const create_memory = betaZodTool({
    name: "create_memory",
    description:
      "Create a brand-new memory note in the vault. Only use this after search_memory / " +
      "find_related_memory confirm no existing note already covers this topic - otherwise " +
      "use update_memory. Never invent facts: only save what the user actually told you.",
    inputSchema: z.object({
      title: z.string().describe("Short, specific note title, e.g. 'Learning Python'"),
      content: z.string().describe("The memory content in prose, written from what the user said"),
      category: z.string().describe("e.g. Personal, Project, Business, Knowledge, Idea, Task, Plan"),
      folder: z
        .string()
        .describe("Vault-relative folder, e.g. '01 - Me/Goals' or '03 - Business'. Prefer an existing folder from list_vault_folders; only propose a new one when nothing fits."),
      type: z.string().describe("e.g. Preference, Goal, Project, Business information, Person, Idea"),
      importance: IMPORTANCE,
      status: STATUS,
      tags: z.array(z.string()).optional(),
      links: z.array(z.string()).optional().describe("Titles of related existing notes to wikilink"),
    }),
    run: async (input) => {
      const note = createMemory(vaultPath, {
        ...input,
        tags: input.tags ?? [],
        links: input.links ?? [],
      });
      return JSON.stringify({ created: note.relPath, title: note.frontmatter.title });
    },
  });

  const update_memory = betaZodTool({
    name: "update_memory",
    description:
      "Update an existing memory note (found via search_memory / find_related_memory) instead " +
      "of creating a duplicate. Appends new content and/or changes status/importance/tags, and " +
      "always records what changed in the note's history so nothing is silently overwritten.",
    inputSchema: z.object({
      relPath: z.string().describe("relPath of the note to update, from a search result"),
      addContent: z.string().optional().describe("New content to append to the note body"),
      replaceContent: z.string().optional().describe("Use only when the old content should be fully superseded"),
      changeDescription: z.string().describe("One-line description of what changed, for the note's history log"),
      setStatus: STATUS.optional(),
      setImportance: IMPORTANCE.optional(),
      addTags: z.array(z.string()).optional(),
      addLinks: z.array(z.string()).optional(),
    }),
    run: async (input) => {
      const note = updateMemory(vaultPath, input);
      return JSON.stringify({ updated: note.relPath, title: note.frontmatter.title });
    },
  });

  const link_memory = betaZodTool({
    name: "link_memory",
    description: "Add an Obsidian [[wikilink]] connection between two existing notes (bidirectional by default).",
    inputSchema: z.object({
      relPathA: z.string(),
      relPathB: z.string(),
      bidirectional: z.boolean().optional(),
    }),
    run: async (input) => {
      const { a, b } = linkMemory(vaultPath, input.relPathA, input.relPathB, input.bidirectional ?? true);
      return JSON.stringify({ linked: [a.relPath, b.relPath] });
    },
  });

  const forget_memory = betaZodTool({
    name: "forget_memory",
    description:
      "Archive a memory note (moves it to 10 - Archive, never permanently deletes it). Use " +
      "only when the user explicitly asks to forget/remove something.",
    inputSchema: z.object({
      relPath: z.string(),
      reason: z.string(),
    }),
    run: async (input) => {
      const note = forgetMemory(vaultPath, input.relPath, input.reason);
      return JSON.stringify({ archived: note.relPath });
    },
  });

  const summarize_memory = betaZodTool({
    name: "summarize_memory",
    description: "Get a short plain-text summary of one note's current content.",
    inputSchema: z.object({ relPath: z.string(), maxChars: z.number().int().optional() }),
    run: async (input) => summarizeMemory(vaultPath, input.relPath, input.maxChars ?? 280),
  });

  const organize_vault = betaZodTool({
    name: "organize_vault",
    description:
      "Ensure the standard vault folder structure exists and run a health audit " +
      "(duplicates, broken links, orphaned notes, missing metadata, empty folders, outdated " +
      "important notes). Read-only aside from creating missing standard folders.",
    inputSchema: z.object({}),
    run: async () => {
      const { createdFolders, audit } = organizeVault(vaultPath);
      return JSON.stringify({ createdFolders, report: formatAuditReport(audit) });
    },
  });

  return [
    search_memory,
    recall_memory,
    find_related_memory,
    list_vault_folders,
    create_memory,
    update_memory,
    link_memory,
    forget_memory,
    summarize_memory,
    organize_vault,
  ];
}

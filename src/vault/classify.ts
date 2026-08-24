import type { ClassificationResult, Importance } from "../types.js";

interface Rule {
  category: string;
  type: string;
  folder: string;
  importance: Importance;
  tags: string[];
  /** Regexes tested against the lowercased input text. */
  patterns: RegExp[];
  /** Higher priority rules are checked first when multiple match. */
  priority: number;
}

// Ordered heuristic routing table (spec section 4/5). This is the
// deterministic fallback classifier used by the CLI and by tests; in chat
// mode Claude itself decides category/folder via the create_memory tool,
// using its own judgement, and can fall back to these same folder names.
const RULES: Rule[] = [
  {
    category: "Business",
    type: "Business information",
    folder: "03 - Business",
    importance: "IMPORTANT",
    tags: ["business"],
    patterns: [
      /\bsupplier\b/, /\bwholesale\b/, /\breseller\b/, /\bk1 ?resell/i,
      /\binvoice\b/, /\bcustomer\b/, /\bclient\b/, /\bprice(s|d|ing)?\b/,
      /\bmargin\b/, /\brevenue\b/, /\bprofit\b/, /\border(s|ed)?\b/,
      /\bbusiness\b/, /\bvendor\b/, /\bcompany\b/,
    ],
    priority: 10,
  },
  {
    category: "Project",
    type: "Project",
    folder: "02 - Projects",
    importance: "IMPORTANT",
    tags: ["project"],
    patterns: [
      /\bbuild(ing)? (a|an|the|my)\b/, /\bwork(ing)? on\b/, /\bnew (website|app|tool|product)\b/,
      /\bproject\b/, /\blaunch(ing)?\b/,
    ],
    priority: 9,
  },
  {
    category: "Personal Development",
    type: "Goal",
    folder: "01 - Me/Goals",
    importance: "IMPORTANT",
    tags: ["goal"],
    patterns: [
      /\bi want to\b/, /\bmy goal\b/, /\bi'?m trying to\b/, /\bi plan to\b/,
      /\bi'?d like to\b/, /\bi hope to\b/, /\blearn(ing)? how to\b/,
      /\bi want to (learn|build|start|become)\b/,
    ],
    priority: 8,
  },
  {
    category: "Personal",
    type: "Preference",
    folder: "01 - Me/Preferences",
    importance: "NORMAL",
    tags: ["preference"],
    patterns: [
      /\bfavou?rite\b/, /\bi prefer\b/, /\bi like\b/, /\bi love\b/, /\bi hate\b/,
      /\bi dislike\b/, /\bi don'?t like\b/, /\bplease (call me|address me)\b/,
      /\bkeep (it|explanations|responses) (simple|short|brief)\b/,
    ],
    priority: 7,
  },
  {
    category: "Personal",
    type: "Routine",
    folder: "01 - Me/Routines",
    importance: "NORMAL",
    tags: ["routine"],
    patterns: [/\bevery (day|morning|night|week)\b/, /\bmy routine\b/, /\bhabit\b/],
    priority: 6,
  },
  {
    category: "Personal",
    type: "Person",
    folder: "01 - Me/Important People",
    importance: "IMPORTANT",
    tags: ["people"],
    patterns: [
      /\bmy (mom|dad|mother|father|brother|sister|wife|husband|partner|friend|colleague|boss|mentor)\b/i,
    ],
    priority: 6,
  },
  {
    category: "Personal",
    type: "School",
    folder: "01 - Me/School",
    importance: "NORMAL",
    tags: ["school"],
    patterns: [/\bschool\b/, /\bclass(es)?\b/, /\bhomework\b/, /\bexam\b/, /\bteacher\b/, /\bcollege\b/, /\buniversity\b/],
    priority: 5,
  },
  {
    category: "Personal",
    type: "Sports",
    folder: "01 - Me/Sports",
    importance: "NORMAL",
    tags: ["sports"],
    patterns: [/\bworkout\b/, /\bgym\b/, /\bpractice\b/, /\bteam\b/, /\bgame\b/, /\bmatch\b/, /\btournament\b/],
    priority: 4,
  },
  {
    category: "Idea",
    type: "Idea",
    folder: "06 - Ideas",
    importance: "NORMAL",
    tags: ["idea"],
    patterns: [/\bwhat if\b/, /\bidea\b/, /\bi had a thought\b/],
    priority: 4,
  },
  {
    category: "Task",
    type: "Task",
    folder: "07 - Tasks",
    importance: "NORMAL",
    tags: ["task"],
    patterns: [/\bremind me to\b/, /\bi need to\b/, /\btodo\b/, /\bto-?do\b/],
    priority: 4,
  },
  {
    category: "Plan",
    type: "Plan",
    folder: "08 - Plans",
    importance: "NORMAL",
    tags: ["plan"],
    patterns: [/\bplanning to\b/, /\bnext steps?\b/, /\bmy plan\b/],
    priority: 3,
  },
  {
    category: "Knowledge",
    type: "Interest",
    folder: "01 - Me/Interests",
    importance: "NORMAL",
    tags: ["interest"],
    patterns: [/\bi'?m interested in\b/, /\bi enjoy\b/, /\bhobby\b/, /\bhobbies\b/],
    priority: 3,
  },
];

const FALLBACK: ClassificationResult = {
  category: "Personal",
  type: "Note",
  folder: "01 - Me/Profile",
  importance: "NORMAL",
  tags: [],
  confidence: 0.2,
};

/**
 * Deterministic keyword-based classifier. Given a piece of text the user
 * said, decides which category/folder/type it belongs to (spec section 4).
 * This never invents facts about the user - it only routes the text they
 * actually provided.
 */
export function classifyText(text: string): ClassificationResult {
  const lower = text.toLowerCase();
  const matches = RULES.filter((rule) => rule.patterns.some((p) => p.test(lower)));

  if (matches.length === 0) {
    return { ...FALLBACK };
  }

  matches.sort((a, b) => b.priority - a.priority);
  const best = matches[0];
  const matchCount = best.patterns.filter((p) => p.test(lower)).length;

  return {
    category: best.category,
    type: best.type,
    folder: best.folder,
    importance: best.importance,
    tags: [...best.tags],
    confidence: Math.min(0.5 + matchCount * 0.15, 0.95),
  };
}

/** All folders the heuristic classifier knows about - used to validate LLM-chosen folders. */
export function knownFolders(): string[] {
  return [...new Set(RULES.map((r) => r.folder))];
}

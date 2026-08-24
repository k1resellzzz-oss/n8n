# JARVIS — Obsidian Memory System

A personal AI assistant whose long-term memory is a real Obsidian vault on
disk, not a context window. Conversations don't persist anything by
themselves — anything worth remembering gets written to the vault as an
actual markdown note with frontmatter, searched before it's duplicated, and
kept connected through `[[wikilinks]]`.

## How it's built

- **`src/vault/`** — the memory engine. Pure filesystem code, no LLM
  required: folder structure, frontmatter read/write, keyword + TF-IDF
  "semantic" search, a rule-based classifier, create/update/link/forget
  primitives, logging, and a vault health audit. Fully covered by
  `test/memory.test.ts`, which runs offline.
- **`src/agent/`** — the JARVIS persona. Wraps the memory engine as Claude
  tool-use tools (`@anthropic-ai/sdk` Tool Runner) and runs an interactive
  chat loop where Claude itself decides what's worth remembering, searches
  before creating, and classifies/routes new information using its own
  judgement — the heuristic classifier in `vault/classify.ts` is the
  deterministic fallback used by the non-chat CLI commands.
- **`src/cli.ts`** — a small CLI for both direct vault operations and
  starting a chat session.
- **`dashboard/index.html`** — a self-contained HUD status console (see
  screenshot/description in the published artifact) showing memory counts by
  domain, priority mix, vault health, and recent activity. It's a static
  snapshot, not a live view — regenerate it with `npm run dashboard:data`
  (writes `scripts/generate-dashboard-data.ts`'s output) and paste the JSON
  into the `#jarvis-data` `<script>` tag in `dashboard/index.html`.

- **`src/agent/voice.ts`** — optional spoken replies. When
  `ELEVENLABS_API_KEY` is set, `jarvis chat` synthesizes each reply via
  ElevenLabs and plays it through whatever audio player is available
  (`afplay` on macOS; `ffplay`/`mpg123`/`mpv`/`cvlc` on Linux; the default
  player on Windows). Entirely best-effort — a TTS/network/playback failure
  is logged and swallowed, never breaks the chat turn.

- **`jarvis serve`** (`src/server.ts` + `src/web/talk.html`) — an actual
  talk-to-JARVIS page: a local HTTP server on `localhost:4317` serving a mic
  button. Speech-to-text runs in the browser (Web Speech API, Chrome/Edge),
  the transcript is sent to the server which runs the same Claude agent as
  `jarvis chat` with your `ANTHROPIC_API_KEY` (kept server-side, never sent
  to the browser), and the reply is spoken back via ElevenLabs
  (`/api/speak`) or, if that's not configured, the browser's own
  `speechSynthesis` — so voice replies work even with no ElevenLabs key.
  A text input is always available as a fallback/for browsers without
  speech recognition. This is *not* a published Claude Artifact — an
  Artifact page can't hold an API key or call Claude directly (no such
  capability is granted to this account, and its CSP blocks arbitrary
  outbound requests anyway), so a real two-way voice conversation has to
  run as a local server you control.

## Setup

```bash
npm install
npm run build     # or use `npm run dev -- <command>` during development
```

Copy `.env.example` to `.env` and fill in what you need — `jarvis` loads it
automatically (`.env` is gitignored, so real keys never get committed):

```bash
cp .env.example .env
```

Point JARVIS at your real Obsidian vault:

```bash
JARVIS_VAULT_PATH=/path/to/your/Obsidian/Vault
```

If unset, it defaults to `./vault` (a starter vault is already seeded here).

To make `jarvis chat` speak its replies out loud, add an ElevenLabs key:

```bash
ELEVENLABS_API_KEY=sk_...
ELEVENLABS_VOICE_ID=...   # optional, defaults to the premade "Rachel" voice
```

Get a key at https://elevenlabs.io/app/settings/api-keys. **Never commit a
real key** — `.env` is already gitignored; `.env.example` is the template
that's checked in.

## CLI

```bash
jarvis init                          # create the folder structure + About Me profile
jarvis remember "My favorite programming language is Python."
jarvis recall "what programming language do I like"
jarvis search "python"
jarvis related "AI projects"
jarvis forget "01 - Me/Preferences/Old thing.md" "no longer relevant"
jarvis audit                         # duplicates, broken links, orphans, missing metadata...
jarvis chat                          # interactive Claude-powered JARVIS (needs ANTHROPIC_API_KEY)
jarvis serve [port]                  # talk to JARVIS by voice in the browser (default port 4317)
```

`jarvis remember` / `recall` / `search` use the deterministic, offline
classifier + TF-IDF search — no API key needed. `jarvis chat` is the full
JARVIS experience: Claude reasons about what to save, searches first,
updates instead of duplicating, and links related notes, using the tools in
`src/agent/tools.ts`.

## Testing

```bash
npm test
```

`test/memory.test.ts` runs the exact three scenarios from the spec end to
end against a temp vault: a preference surviving a simulated restart and
being recalled, a goal being *updated* rather than duplicated when more
info comes in, and business info being routed to `03 - Business` while
still linking to a project note — plus archive-never-deletes and
duplicate-detection coverage.

## Notes / honesty about scope

- The vault engine (structure, frontmatter, search, classify, create/
  update/link/forget/audit, logging) is fully implemented and tested
  offline — nothing here is faked.
- The `chat` command's Claude integration is implemented against the
  current Anthropic TypeScript SDK (Tool Runner + Zod tool schemas), but
  this environment has no `ANTHROPIC_API_KEY`, so the live conversation
  loop could not be exercised end-to-end here. Set the key and run
  `npm run chat` to try it for real.
- "Semantic search" is a local TF-IDF/cosine-similarity index, not
  embeddings from an external API — it needs no network access or key, and
  is what powers duplicate detection and the offline `recall`/`search`
  commands. Swapping in real embeddings later is a drop-in change to
  `src/vault/search.ts`.

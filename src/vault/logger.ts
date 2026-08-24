import fs from "node:fs";
import path from "node:path";

const LOG_DIR = "00 - JARVIS/Logs";

function monthFile(vaultPath: string): string {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const dir = path.join(vaultPath, LOG_DIR);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${month}.md`);
}

/**
 * Appends one line to the current month's log file (spec section 18).
 * Only call this for operations worth recording (create/update/link/forget/
 * audit) - not every trivial read.
 */
export function logOperation(vaultPath: string, action: string, details: string): void {
  const file = monthFile(vaultPath);
  const date = new Date().toISOString();
  const line = `- **${date}** — ${action}: ${details}\n`;
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `# JARVIS Memory Log — ${path.basename(file, ".md")}\n\n`, "utf8");
  }
  fs.appendFileSync(file, line, "utf8");
}

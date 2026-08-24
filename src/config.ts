import path from "node:path";
import os from "node:os";

/**
 * Resolves the Obsidian vault location from the environment.
 * JARVIS_VAULT_PATH should point at the user's real Obsidian vault folder
 * on their machine. Falls back to a local ./vault so the system works
 * out of the box in this repo/sandbox.
 */
export function getVaultPath(): string {
  const fromEnv = process.env.JARVIS_VAULT_PATH;
  if (fromEnv && fromEnv.trim().length > 0) {
    return path.resolve(fromEnv.trim());
  }
  return path.resolve(process.cwd(), "vault");
}

export function getModel(): string {
  return process.env.JARVIS_MODEL?.trim() || "claude-opus-5";
}

export function getUserName(): string {
  return process.env.JARVIS_USER_NAME?.trim() || "the user";
}

export const HOME_DIR = os.homedir();

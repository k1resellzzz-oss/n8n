import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageParam, BetaTextBlock } from "@anthropic-ai/sdk/resources/beta/messages";
import { buildTools } from "./tools.js";
import { buildSystemPrompt } from "./system-prompt.js";
import { getModel, getUserName, getVaultPath } from "../config.js";
import { ensureVaultStructure } from "../vault/structure.js";
import { ensureAboutMeProfile } from "../vault/profile.js";
import { speak, voiceEnabled } from "./voice.js";

export async function runChat(): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error(
      "No Anthropic credentials found. Set ANTHROPIC_API_KEY (or run `ant auth login`) " +
        "before starting jarvis chat.",
    );
    process.exitCode = 1;
    return;
  }

  const vaultPath = getVaultPath();
  ensureVaultStructure(vaultPath);
  ensureAboutMeProfile(vaultPath);

  const client = new Anthropic();
  const tools = buildTools(vaultPath);
  const system = buildSystemPrompt(getUserName());
  const model = getModel();

  const history: BetaMessageParam[] = [];
  const rl = readline.createInterface({ input: stdin, output: stdout });

  console.log(`JARVIS is online. Vault: ${vaultPath}`);
  console.log(voiceEnabled() ? "Voice replies: on (ElevenLabs)." : "Voice replies: off (set ELEVENLABS_API_KEY to enable).");
  console.log("Type a message, or /exit to quit.\n");

  try {
    while (true) {
      const userInput = await rl.question("you> ");
      const trimmed = userInput.trim();
      if (trimmed === "/exit" || trimmed === "/quit") break;
      if (trimmed.length === 0) continue;

      history.push({ role: "user", content: trimmed });

      const finalMessage = await client.beta.messages.toolRunner({
        model,
        max_tokens: 4096,
        system,
        tools,
        messages: history,
      });

      history.push({ role: "assistant", content: finalMessage.content });

      const text = finalMessage.content
        .filter((b): b is BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      console.log(`jarvis> ${text}\n`);
      if (text.trim().length > 0) void speak(text); // fire-and-forget: never blocks the next prompt
    }
  } finally {
    rl.close();
  }
}

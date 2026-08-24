import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageParam, BetaTextBlock } from "@anthropic-ai/sdk/resources/beta/messages";
import { buildTools } from "./agent/tools.js";
import { buildSystemPrompt } from "./agent/system-prompt.js";
import { getModel, getUserName, getVaultPath } from "./config.js";
import { ensureVaultStructure } from "./vault/structure.js";
import { ensureAboutMeProfile } from "./vault/profile.js";
import { synthesizeSpeech, voiceEnabled } from "./agent/voice.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readJsonBody(req: http.IncomingMessage, maxBytes = 1_000_000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new Error("invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(payload);
}

export async function startServer(port = 4317): Promise<void> {
  const vaultPath = getVaultPath();
  ensureVaultStructure(vaultPath);
  ensureAboutMeProfile(vaultPath);

  const hasCreds = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const client = hasCreds ? new Anthropic() : null;
  const tools = buildTools(vaultPath);
  const system = buildSystemPrompt(getUserName());
  const model = getModel();

  // Single local conversation - this is a personal, single-user localhost server.
  let history: BetaMessageParam[] = [];

  const talkHtmlPath = path.join(__dirname, "web", "talk.html");

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

        if (req.method === "GET" && url.pathname === "/") {
          const html = fs.readFileSync(talkHtmlPath, "utf8").replace(
            "__VOICE_ENABLED__",
            voiceEnabled() ? "true" : "false",
          );
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(html);
          return;
        }

        if (req.method === "GET" && url.pathname === "/api/status") {
          sendJson(res, 200, { ready: hasCreds, voiceEnabled: voiceEnabled(), vaultPath, model });
          return;
        }

        if (req.method === "POST" && url.pathname === "/api/reset") {
          history = [];
          sendJson(res, 200, { ok: true });
          return;
        }

        if (req.method === "POST" && url.pathname === "/api/chat") {
          if (!client) {
            sendJson(res, 503, { error: "ANTHROPIC_API_KEY is not set on the server." });
            return;
          }
          const body = (await readJsonBody(req)) as { message?: unknown };
          const message = typeof body.message === "string" ? body.message.trim() : "";
          if (!message) {
            sendJson(res, 400, { error: "message is required" });
            return;
          }

          history.push({ role: "user", content: message });
          const finalMessage = await client.beta.messages.toolRunner({
            model,
            max_tokens: 4096,
            system,
            tools,
            messages: history,
          });
          history.push({ role: "assistant", content: finalMessage.content });

          const reply = finalMessage.content
            .filter((b): b is BetaTextBlock => b.type === "text")
            .map((b) => b.text)
            .join("\n");
          sendJson(res, 200, { reply });
          return;
        }

        if (req.method === "POST" && url.pathname === "/api/speak") {
          if (!voiceEnabled()) {
            sendJson(res, 503, { error: "ELEVENLABS_API_KEY is not set on the server." });
            return;
          }
          const body = (await readJsonBody(req)) as { text?: unknown };
          const text = typeof body.text === "string" ? body.text.trim() : "";
          if (!text) {
            sendJson(res, 400, { error: "text is required" });
            return;
          }
          try {
            const audio = await synthesizeSpeech(text);
            res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length });
            res.end(audio);
          } catch (err) {
            sendJson(res, 502, { error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }

        sendJson(res, 404, { error: "not found" });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    })();
  });

  await new Promise<void>((resolve) => server.listen(port, resolve));

  console.log(`JARVIS is listening at http://localhost:${port}`);
  console.log(`Vault: ${vaultPath}`);
  console.log(hasCreds ? "Chat: ready (ANTHROPIC_API_KEY set)." : "Chat: NOT ready - set ANTHROPIC_API_KEY.");
  console.log(
    voiceEnabled()
      ? "Voice: ElevenLabs enabled - JARVIS will speak with your configured voice."
      : "Voice: using the browser's built-in speech synthesis (set ELEVENLABS_API_KEY for a better voice).",
  );
  console.log("Open that URL, allow microphone access, and press the mic to talk.");
}

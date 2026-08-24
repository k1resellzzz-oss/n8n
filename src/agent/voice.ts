import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { getElevenLabsApiKey, getElevenLabsVoiceId } from "../config.js";

const TTS_MODEL = "eleven_turbo_v2_5";

export function voiceEnabled(): boolean {
  return Boolean(getElevenLabsApiKey());
}

/**
 * Synthesizes `text` via ElevenLabs and returns the raw MP3 bytes.
 * Throws on API/network failure - callers should treat voice as
 * best-effort and not let a TTS failure break the chat turn.
 */
export async function synthesizeSpeech(text: string): Promise<Buffer> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not set");
  const voiceId = getElevenLabsVoiceId();

  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text,
      model_id: TTS_MODEL,
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${detail.slice(0, 300)}`);
  }

  return Buffer.from(await res.arrayBuffer());
}

function trySpawn(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(cmd, args, { stdio: "ignore" });
    child.on("error", () => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    });
    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        resolve(code === 0);
      }
    });
  });
}

/** Best-effort audio playback across macOS/Linux/Windows. Never throws. */
async function playAudioFile(filePath: string): Promise<boolean> {
  const candidates: [string, string[]][] =
    process.platform === "darwin"
      ? [["afplay", [filePath]]]
      : process.platform === "win32"
        ? [["cmd", ["/c", "start", "", filePath]]]
        : [
            ["ffplay", ["-nodisp", "-autoexit", "-loglevel", "quiet", filePath]],
            ["mpg123", ["-q", filePath]],
            ["mpv", ["--no-video", "--really-quiet", filePath]],
            ["cvlc", ["--play-and-exit", "--quiet", filePath]],
          ];

  for (const [cmd, args] of candidates) {
    if (await trySpawn(cmd, args)) return true;
  }
  return false;
}

/**
 * Speaks `text` out loud via ElevenLabs + a local audio player, if voice is
 * configured. Fully best-effort: any failure is logged to stderr and
 * swallowed so it never interrupts the chat loop. Returns the path to the
 * saved MP3 (kept around, not a temp file, so you can replay it) or null if
 * voice is disabled/failed.
 */
export async function speak(text: string): Promise<string | null> {
  if (!voiceEnabled()) return null;
  try {
    const audio = await synthesizeSpeech(text);
    const dir = path.join(os.tmpdir(), "jarvis-speech");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}.mp3`);
    fs.writeFileSync(file, audio);

    const played = await playAudioFile(file);
    if (!played) {
      console.error(
        `[voice] Saved reply audio to ${file} but couldn't find a player ` +
          `(tried afplay/ffplay/mpg123/mpv/cvlc) - install one, or open the file manually.`,
      );
    }
    return file;
  } catch (err) {
    console.error(`[voice] ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

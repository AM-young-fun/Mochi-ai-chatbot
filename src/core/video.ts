/**
 * Video frames without a video model: ffmpeg pulls a few stills out of the clip,
 * and those stills go to the bot's ordinary vision model. No model has to accept
 * a video for this to work, and a missing ffmpeg leaves the bot with the caption
 * instead of an error.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = promisify(execFile);

export interface VideoReading {
  /** JPEG stills as data: URLs, in time order. */
  frames: string[];
  seconds?: number;
}

export async function videoFrames(dataUrl: string, maxFrames = 4): Promise<VideoReading> {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) return { frames: [] };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mochi-video-"));
  const input = path.join(dir, "in.mp4");
  try {
    await fs.writeFile(input, Buffer.from(match[2], "base64"));
    let seconds: number | undefined;
    try {
      const { stdout } = await run("ffprobe", [
        "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input,
      ]);
      const value = Number(String(stdout).trim());
      if (Number.isFinite(value) && value > 0) seconds = value;
    } catch {
      /* no ffprobe: the frame pass still works */
    }
    const pattern = path.join(dir, "f%03d.jpg");
    // One frame every few seconds, evenly over the clip; a short clip still
    // yields a single frame at the start.
    const every = seconds ? Math.max(1, Math.floor(seconds / maxFrames)) : 2;
    await run("ffmpeg", [
      "-y", "-i", input, "-vf", `fps=1/${every},scale='min(1024,iw)':-2`,
      "-frames:v", String(maxFrames), pattern,
    ], { timeout: 30_000 });
    const files = (await fs.readdir(dir)).filter((f) => f.startsWith("f") && f.endsWith(".jpg")).sort();
    const frames: string[] = [];
    for (const file of files.slice(0, maxFrames)) {
      const bytes = await fs.readFile(path.join(dir, file));
      frames.push(`data:image/jpeg;base64,${bytes.toString("base64")}`);
    }
    return { frames, seconds };
  } catch {
    return { frames: [] };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

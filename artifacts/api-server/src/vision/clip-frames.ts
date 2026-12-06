import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ffmpeg from "@ffmpeg-installer/ffmpeg";

const run = promisify(execFile);

export async function clipContactSheet(bytes: Buffer, mimeType: string): Promise<Buffer> {
  const extension = mimeType === "image/gif" ? "gif" : mimeType === "video/webm" ? "webm" : "mp4";
  const directory = await mkdtemp(join(tmpdir(), "echo-vision-"));
  try {
    const input = join(directory, `clip.${extension}`);
    await writeFile(input, bytes);
    // Probe duration with the bundled ffmpeg, then sample across the clip rather than only its opening.
    const probe = await run(ffmpeg.path, ["-nostdin", "-v", "info", "-protocol_whitelist", "file,pipe", "-i", input, "-t", "0", "-f", "null", "-"], { timeout: 8000, maxBuffer: 512 * 1024 });
    const durationMatch = String(probe.stderr).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const duration = durationMatch ? Number(durationMatch[1])*3600 + Number(durationMatch[2])*60 + Number(durationMatch[3]) : 0;
    const fps = duration > 0 ? Math.min(12 / duration, 30) : 2;
    const { stdout } = await run(ffmpeg.path, [
      "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file,pipe",
      ...(extension === "gif" ? ["-ignore_loop", "1"] : []),
      "-i", input,
      "-filter_threads", "1",
      "-vf", `fps=${fps},scale=360:360:force_original_aspect_ratio=decrease,pad=360:360:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=4x3:padding=4:margin=4`,
      "-an", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1",
    ], { encoding: "buffer", timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
    if (!stdout.length) throw new Error("No decodable frames");
    return stdout;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

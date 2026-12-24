import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { folder } from "./store";

const BARS = 56;
const SAMPLE_RATE = 4000;
const pending = new Map<string, Promise<string>>();

/** Desenho da voz da música em SVG, usado como máscara na lista. É feito no primeiro pedido e guardado. */
export function voiceDrawing(id: string): Promise<string> {
  const target = path.join(folder(id), "voice.svg");
  if (existsSync(target)) return Promise.resolve(target);
  let job = pending.get(target);
  if (!job) {
    job = draw(path.join(folder(id), "vocals.mp3"), target).finally(() => pending.delete(target));
    pending.set(target, job);
  }
  return job;
}

async function draw(vocals: string, target: string) {
  const pcm = await new Promise<Buffer>((resolve, reject) => {
    const args = ["-v", "error", "-i", vocals, "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "-"];
    const ffmpeg = spawn("ffmpeg", args, { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
    const chunks: Buffer[] = [];
    ffmpeg.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg saiu com código ${code}`))));
  });
  const samples = Math.floor(pcm.length / 2);
  const size = Math.max(Math.floor(samples / BARS), 1);
  const levels = Array.from({ length: BARS }, (_, bar) => {
    let sum = 0;
    for (let i = bar * size; i < Math.min((bar + 1) * size, samples); i++) sum += pcm.readInt16LE(i * 2) ** 2;
    return Math.sqrt(sum / size);
  });
  const top = Math.max(...levels, 1);
  const bars = levels.map((level, i) => {
    const half = Math.max(0.75, (level / top) * 12);
    return `M${i + 0.5} ${(12 - half).toFixed(1)}V${(12 + half).toFixed(1)}`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BARS} 24" preserveAspectRatio="none"><path d="${bars.join("")}" stroke="#000" stroke-width=".5"/></svg>`;
  await writeFile(`${target}.part`, svg);
  await rename(`${target}.part`, target);
  return target;
}

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rename } from "node:fs/promises";
import path from "node:path";
import { folder } from "./store";

export const STEMS = ["instrumental", "vocals"] as const;
export type Stem = (typeof STEMS)[number];
export const MAX_KEY = 6;

const pending = new Map<string, Promise<string>>();

/** Caminho da faixa no tom pedido (em semitons). Tons diferentes de 0 são gerados uma vez e guardados. */
export function stemFile(id: string, stem: Stem, key: number): Promise<string> {
  const original = path.join(folder(id), `${stem}.mp3`);
  if (key === 0) return Promise.resolve(original);
  const target = path.join(folder(id), `${stem}.${key > 0 ? "+" : ""}${key}.mp3`);
  if (existsSync(target)) return Promise.resolve(target);
  let job = pending.get(target);
  if (!job) {
    job = shiftKey(original, target, stem, key).finally(() => pending.delete(target));
    pending.set(target, job);
  }
  return job;
}

async function shiftKey(from: string, to: string, stem: Stem, key: number) {
  // Manter os formantes evita a "voz de esquilo" na voz guia.
  const filter = `rubberband=pitch=${2 ** (key / 12)}${stem === "vocals" ? ":formant=preserved" : ""}`;
  const partial = to.replace(/\.mp3$/, ".part.mp3");
  await new Promise<void>((resolve, reject) => {
    const args = ["-v", "error", "-y", "-i", from, "-af", filter, "-c:a", "libmp3lame", "-b:a", "320k", partial];
    const ffmpeg = spawn("ffmpeg", args, { windowsHide: true, stdio: ["ignore", "ignore", "inherit"] });
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg saiu com código ${code}`))));
  });
  await rename(partial, to);
  return to;
}

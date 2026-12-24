import { spawn } from "node:child_process";
import { put } from "@vercel/blob";
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { blobPath, CLOUD, readBlob } from "./cloud";
import { songFile } from "./library";
import { sendFile } from "./http";
import { folder, ROOT } from "./store";

export const STEMS = ["instrumental", "vocals"] as const;
export type Stem = (typeof STEMS)[number];
export const MAX_KEY = 6;

/** O site guarda cópias leves: a música inteira é baixada antes de tocar, muitas vezes pela rede do celular. */
const SITE_BITRATE: Record<Stem, string> = { instrumental: "160k", vocals: "96k" };

/** No site, o ffmpeg vai junto com o app (scripts/ffmpeg.mjs); no computador é o instalado. */
const BUNDLED = path.join(ROOT, "bin", "ffmpeg");
const FFMPEG = CLOUD && existsSync(BUNDLED) ? BUNDLED : "ffmpeg";

const pending = new Map<string, Promise<string>>();

/** A faixa no tom pedido (em semitons). Tons diferentes de 0 são gerados uma vez e guardados. */
export async function stem(id: string, name: Stem, key: number): Promise<Response> {
  if (key === 0) return songFile(id, `${name}.mp3`, "audio/mpeg");
  if (!CLOUD) return sendFile(await stemFile(id, name, key), "audio/mpeg");
  const saved = `${name}.${key}.mp3`;
  if (!(await readBlob(blobPath(id, saved)))) await shiftInCloud(id, name, key, saved);
  return songFile(id, saved, "audio/mpeg");
}

async function shiftInCloud(id: string, name: Stem, key: number, saved: string) {
  const original = await readBlob(blobPath(id, `${name}.mp3`));
  if (!original) return;
  const dir = await mkdtemp(path.join(tmpdir(), "tom-"));
  try {
    const from = path.join(dir, "original.mp3");
    await pipeline(Readable.fromWeb(original.stream as ReadableStream), createWriteStream(from));
    const shifted = await shiftKey(from, path.join(dir, "novo.mp3"), name, key, SITE_BITRATE[name]);
    await put(blobPath(id, saved), await readFile(shifted), { access: "private", contentType: "audio/mpeg", allowOverwrite: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function stemFile(id: string, stem: Stem, key: number): Promise<string> {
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

/** Cópia leve de uma faixa, para o site. */
export async function lightCopy(from: string, name: Stem): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), "copia-"));
  try {
    return await readFile(await encode(from, path.join(dir, "leve.mp3"), SITE_BITRATE[name]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function shiftKey(from: string, to: string, stem: Stem, key: number, bitrate = "320k") {
  // Manter os formantes evita a "voz de esquilo" na voz guia.
  return encode(from, to, bitrate, `rubberband=pitch=${2 ** (key / 12)}${stem === "vocals" ? ":formant=preserved" : ""}`);
}

async function encode(from: string, to: string, bitrate: string, filter = "anull") {
  const partial = to.replace(/\.mp3$/, ".part.mp3");
  await new Promise<void>((resolve, reject) => {
    const args = ["-v", "error", "-y", "-i", from, "-af", filter, "-c:a", "libmp3lame", "-b:a", bitrate, partial];
    const ffmpeg = spawn(FFMPEG, args, { windowsHide: true, stdio: ["ignore", "ignore", "inherit"] });
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg saiu com código ${code}`))));
  });
  await rename(partial, to);
  return to;
}

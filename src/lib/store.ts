import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Lyrics, Song, Source } from "./types";

export const ROOT = /*turbopackIgnore: true*/ process.cwd();
const SONGS = path.join(ROOT, "data", "songs");

// Um só mapa por processo, mesmo quando o `next dev` recarrega os módulos.
const shared = globalThis as unknown as { __songs?: Map<string, Song> };

function songs(): Map<string, Song> {
  if (shared.__songs) return shared.__songs;
  const map = new Map<string, Song>();
  mkdirSync(SONGS, { recursive: true });
  for (const id of readdirSync(SONGS)) {
    try {
      map.set(id, JSON.parse(readFileSync(path.join(SONGS, id, "song.json"), "utf8")));
    } catch {
      // Pasta sem song.json legível: um envio que não terminou.
    }
  }
  return (shared.__songs = map);
}

export const folder = (id: string) => path.join(SONGS, id);

export const listSongs = () => [...songs().values()].sort((a, b) => b.createdAt - a.createdAt);

export const getSong = (id: string) => songs().get(id);

export function newId() {
  return randomBytes(6).toString("hex");
}

export async function createSong(source: Source, title: string, id = newId()): Promise<Song> {
  const song: Song = {
    id,
    title,
    artist: "",
    source,
    step: "queued",
    progress: 0,
    createdAt: Date.now(),
    hasCover: false,
    offset: 0,
  };
  await mkdir(folder(id), { recursive: true });
  songs().set(id, song);
  await save(song);
  return song;
}

async function save(song: Song) {
  await writeFile(path.join(folder(song.id), "song.json"), JSON.stringify(song, null, 2));
}

export async function updateSong(id: string, patch: Partial<Song>) {
  const song = songs().get(id);
  if (!song) return;
  // O andamento muda várias vezes por segundo; só a mudança de etapa vai para o disco.
  const onlyProgress = Object.keys(patch).every((k) => k === "progress");
  Object.assign(song, patch);
  if (!onlyProgress) await save(song);
}

export async function deleteSong(id: string) {
  songs().delete(id);
  await rm(folder(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

export async function readLyrics(id: string): Promise<Lyrics | null> {
  try {
    return JSON.parse(await readFile(path.join(folder(id), "lyrics.json"), "utf8"));
  } catch {
    return null;
  }
}

export async function writeLyrics(id: string, lyrics: Lyrics) {
  await writeFile(path.join(folder(id), "lyrics.json"), JSON.stringify(lyrics));
}

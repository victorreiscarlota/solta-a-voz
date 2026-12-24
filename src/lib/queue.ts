import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { findLyrics } from "./lyrics";
import { publishSoon } from "./publish";
import { folder, getSong, listSongs, readLyrics, updateSong, writeLyrics } from "./store";
import type { AlignedCandidate, Candidate, Lyrics } from "./types";
import { runWorker } from "./worker";

const shared = globalThis as unknown as {
  __queue?: { tail: Promise<unknown>; running: Map<string, AbortController> };
};

function queue() {
  if (!shared.__queue) {
    shared.__queue = { tail: Promise.resolve(), running: new Map() };
    // O servidor caiu no meio de alguma música: retoma.
    for (const song of listSongs().reverse()) {
      if (song.step !== "ready" && song.step !== "error") enqueueSong(song.id);
    }
  }
  return shared.__queue;
}

export const wakeQueue = () => void queue();

/** Uma tarefa por vez: duas separações juntas não cabem na memória da placa de vídeo. */
function enqueue<T>(id: string, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const q = queue();
  const run = q.tail.then(async () => {
    const abort = new AbortController();
    q.running.set(id, abort);
    try {
      return await task(abort.signal);
    } finally {
      q.running.delete(id);
      publishSoon();
    }
  });
  q.tail = run.catch(() => {});
  return run;
}

export function enqueueSong(id: string) {
  enqueue(id, (signal) => prepare(id, signal)).catch(async (error) => {
    if (!getSong(id)) return; // apagada durante o preparo
    console.error(`[${id}]`, error);
    await updateSong(id, { step: "error", error: error instanceof Error ? error.message : String(error) });
  });
}

export const cancel = (id: string) => queue().running.get(id)?.abort();

interface Resolved {
  title: string;
  artist: string;
  file: string;
  hasCover: boolean;
  duration: number;
  audioUrl?: string;
  embeddedLyrics: string | null;
}

async function prepare(id: string, signal: AbortSignal) {
  let song = getSong(id);
  if (!song) return;
  const dir = folder(id);
  const onProgress = (progress: number) => void updateSong(id, { progress });
  const hasStems = () => ["vocals.mp3", "instrumental.mp3"].every((f) => existsSync(path.join(dir, f)));

  if (!hasStems()) {
    await updateSong(id, { step: "resolve", progress: 0, error: undefined });
    const found = await runWorker<Resolved>("resolve", { source: song.source, folder: dir }, { onProgress, signal });
    await updateSong(id, { ...found, embeddedLyrics: found.embeddedLyrics ?? undefined });
    song = getSong(id)!;
  }

  const { title, artist, embeddedLyrics } = song;
  const lyrics = findLyrics(title, artist, song.duration, signal);
  if (!hasStems()) {
    await updateSong(id, { step: "separate", progress: 0 });
    const input = { folder: dir, file: song.file };
    await runWorker("separate", input, { onProgress, signal });
    // O original já não serve para nada; as duas faixas ficam.
    await rm(path.join(dir, song.file!), { force: true });
  }

  await updateSong(id, { step: "align", progress: 0 });
  const candidates = await lyrics;
  if (embeddedLyrics) candidates.unshift({ source: "Arquivo", text: embeddedLyrics });
  const aligned = await align(id, candidates, true, signal, onProgress);
  await writeLyrics(id, aligned.lyrics);
  await updateSong(id, { step: "ready", progress: 1, instrumental: aligned.instrumental });
}

/** Mede cada letra contra a voz gravada e escolhe a que melhor encaixa. */
async function align(
  id: string,
  candidates: Candidate[],
  transcribe: boolean,
  signal: AbortSignal,
  onProgress?: (p: number) => void,
): Promise<{ lyrics: Lyrics; instrumental: boolean }> {
  const result = await runWorker<{ instrumental: boolean; candidates: AlignedCandidate[] }>(
    "align",
    { folder: folder(id), candidates, transcribe },
    { onProgress, signal },
  );
  const scores = result.candidates.map((c) => c.score);
  return {
    lyrics: { chosen: scores.indexOf(Math.max(...scores)), candidates: result.candidates },
    instrumental: result.instrumental,
  };
}

/** Procura de novo, com o nome corrigido pela pessoa. */
export function searchLyricsAgain(id: string, title: string, artist: string) {
  return enqueue(id, async (signal) => {
    const candidates = await findLyrics(title, artist, getSong(id)?.duration, signal);
    if (!candidates.length) throw new Error("Nenhum site tem essa letra. Confira o nome ou cole a letra você mesmo.");
    const { lyrics } = await align(id, candidates, false, signal);
    if (!lyrics.candidates.length) throw new Error("Achei uma letra, mas ela não cabe na duração dessa música.");
    await writeLyrics(id, lyrics);
    await updateSong(id, { title, artist, instrumental: false });
    return lyrics;
  });
}

/** Encaixa na música uma letra colada pela pessoa. */
export function applyCustomLyrics(id: string, text: string) {
  return enqueue(id, async (signal) => {
    const { lyrics } = await align(id, [{ source: "Colada por você", text }], false, signal);
    if (!lyrics.candidates.length) throw new Error("Não consegui encaixar essa letra na música.");
    const old = (await readLyrics(id))?.candidates.filter((c) => c.source !== "Colada por você") ?? [];
    const merged = { chosen: 0, candidates: [...lyrics.candidates, ...old] };
    await writeLyrics(id, merged);
    return merged;
  });
}

import path from "node:path";
import { cache } from "react";
import { blobPath, CLOUD, readBlob, readJson, readLibrary } from "./cloud";
import { fail, FILE_CACHE, sendFile } from "./http";
import { folder, getSong, listSongs, readLyrics } from "./store";
import type { Lyrics, Song } from "./types";

// O que as telas leem: do disco no computador, do Blob no site publicado.

export const allSongs = cache(async (): Promise<Song[]> => (CLOUD ? (await readLibrary()).songs : listSongs()));

export const findSong = async (id: string) => (await allSongs()).find((s) => s.id === id);

export const songLyrics = (id: string) => (CLOUD ? readJson<Lyrics>(blobPath(id, "lyrics.json")) : readLyrics(id));

/** No site, o próprio arquivo diz se a música existe; o formato do id impede sair da pasta dela. */
export const validId = (id: string) => (CLOUD ? /^[0-9a-f]{12}$/.test(id) : !!getSong(id));

export async function songFile(id: string, name: string, type: string): Promise<Response> {
  if (!validId(id)) return fail("Música não encontrada.", 404);
  if (!CLOUD) return sendFile(path.join(folder(id), name), type);
  const found = await readBlob(blobPath(id, name));
  if (!found) return fail("Arquivo não encontrado.", 404);
  return new Response(found.stream, {
    headers: { "content-type": type, "content-length": String(found.blob.size), "cache-control": FILE_CACHE },
  });
}

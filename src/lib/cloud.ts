import { get } from "@vercel/blob";
import type { Song } from "./types";

/** Publicado na Vercel, o app só canta: quem prepara as músicas é o computador, que as copia para o Blob (publish.ts). */
export const CLOUD = process.env.VERCEL === "1";

export const LIBRARY = "library.json";

export interface Library {
  songs: Song[];
  /** Tamanho e data de cada arquivo copiado, para só enviar de novo o que mudou */
  files: Record<string, string>;
}

export const blobPath = (id: string, name: string) => `songs/${id}/${name}`;

export async function readBlob(pathname: string, fresh = false) {
  const found = await get(pathname, { access: "private", useCache: !fresh });
  return found?.statusCode === 200 ? found : null;
}

/** Os JSON são reescritos, então são lidos sem passar pelo cache. */
export async function readJson<T>(pathname: string): Promise<T | null> {
  const found = await readBlob(pathname, true);
  return found && ((await new Response(found.stream).json()) as T);
}

export const readLibrary = async (): Promise<Library> => (await readJson<Library>(LIBRARY)) ?? { songs: [], files: {} };

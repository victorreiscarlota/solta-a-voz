import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

/** O áudio e a capa de uma música não mudam; quem canta de novo não baixa de novo. */
export const FILE_CACHE = "private, max-age=86400";

export const fail = (error: unknown, status = 400) =>
  Response.json({ error: error instanceof Error ? error.message : String(error) }, { status });

export async function sendFile(file: string, type: string) {
  const info = await stat(file).catch(() => null);
  if (!info) return fail("Arquivo não encontrado.", 404);
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: { "content-type": type, "content-length": String(info.size), "cache-control": FILE_CACHE },
  });
}

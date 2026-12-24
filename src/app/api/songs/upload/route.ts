import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { fail } from "@/lib/http";
import { enqueueSong } from "@/lib/queue";
import { createSong, folder, newId } from "@/lib/store";

export async function POST(request: Request) {
  const name = path.basename(new URL(request.url).searchParams.get("name") ?? "");
  if (!name || !request.body) return fail("Nenhum arquivo chegou. Tente enviar de novo.");
  const id = newId();
  const file = `source${path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "")}`;
  await mkdir(folder(id), { recursive: true });
  try {
    await pipeline(Readable.fromWeb(request.body as ReadableStream), createWriteStream(path.join(folder(id), file)));
  } catch {
    await rm(folder(id), { recursive: true, force: true });
    return fail("O envio foi interrompido. Tente de novo.");
  }
  const song = await createSong({ kind: "file", file, name }, path.parse(name).name, id);
  enqueueSong(id);
  return Response.json(song, { status: 201 });
}

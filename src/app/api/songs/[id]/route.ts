import { fail } from "@/lib/http";
import { publishSoon } from "@/lib/publish";
import { cancel, enqueueSong } from "@/lib/queue";
import { deleteSong, getSong, updateSong } from "@/lib/store";

export async function GET(_: Request, ctx: RouteContext<"/api/songs/[id]">) {
  const song = getSong((await ctx.params).id);
  return song ? Response.json(song) : fail("Música não encontrada.", 404);
}

/** Guarda o ajuste da letra ou tenta de novo uma música que falhou. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/songs/[id]">) {
  const song = getSong((await ctx.params).id);
  if (!song) return fail("Música não encontrada.", 404);
  const { offset, retry } = await request.json();
  if (typeof offset === "number" && Number.isFinite(offset)) {
    await updateSong(song.id, { offset });
    publishSoon();
  }
  if (retry && song.step === "error") {
    await updateSong(song.id, { step: "queued", progress: 0, error: undefined });
    enqueueSong(song.id);
  }
  return Response.json(getSong(song.id));
}

export async function DELETE(_: Request, ctx: RouteContext<"/api/songs/[id]">) {
  const song = getSong((await ctx.params).id);
  if (!song) return fail("Música não encontrada.", 404);
  cancel(song.id);
  await deleteSong(song.id);
  publishSoon();
  return new Response(null, { status: 204 });
}

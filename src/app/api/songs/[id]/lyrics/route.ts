import { fail } from "@/lib/http";
import { publishSoon } from "@/lib/publish";
import { applyCustomLyrics, searchLyricsAgain } from "@/lib/queue";
import { getSong, readLyrics, writeLyrics } from "@/lib/store";

export async function PUT(request: Request, ctx: RouteContext<"/api/songs/[id]/lyrics">) {
  const song = getSong((await ctx.params).id);
  if (!song || song.step !== "ready") return fail("Essa música ainda não está pronta.", 404);
  const body = await request.json();
  try {
    if (typeof body.choose === "number") {
      const lyrics = await readLyrics(song.id);
      if (!lyrics?.candidates[body.choose]) return fail("Essa letra não existe mais.", 404);
      const updated = { ...lyrics, chosen: body.choose };
      await writeLyrics(song.id, updated);
      publishSoon();
      return Response.json(updated);
    }
    if (typeof body.text === "string" && body.text.trim()) {
      return Response.json(await applyCustomLyrics(song.id, body.text));
    }
    if (typeof body.title === "string" && body.title.trim()) {
      return Response.json(await searchLyricsAgain(song.id, body.title.trim(), String(body.artist ?? "").trim()));
    }
  } catch (error) {
    return fail(error, 422);
  }
  return fail("Faltou dizer o que fazer com a letra.");
}

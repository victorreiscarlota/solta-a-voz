import { MAX_KEY, STEMS, stemFile, type Stem } from "@/lib/audio";
import { fail, sendFile } from "@/lib/http";
import { getSong } from "@/lib/store";

export async function GET(request: Request, ctx: RouteContext<"/api/songs/[id]/audio/[stem]">) {
  const { id, stem } = await ctx.params;
  const key = Number(new URL(request.url).searchParams.get("key") ?? 0);
  if (!getSong(id) || !STEMS.includes(stem as Stem)) return fail("Faixa não encontrada.", 404);
  if (!Number.isInteger(key) || Math.abs(key) > MAX_KEY) return fail("Esse tom não existe.");
  try {
    return await sendFile(await stemFile(id, stem as Stem, key), "audio/mpeg");
  } catch (error) {
    console.error(error);
    return fail("Não consegui mudar o tom dessa música.", 500);
  }
}

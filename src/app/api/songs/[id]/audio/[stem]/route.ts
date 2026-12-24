import { MAX_KEY, stem as audio, STEMS, type Stem } from "@/lib/audio";
import { fail } from "@/lib/http";
import { validId } from "@/lib/library";

/** No site, mudar o tom de uma música inteira leva dezenas de segundos na primeira vez. */
export const maxDuration = 300;

export async function GET(request: Request, ctx: RouteContext<"/api/songs/[id]/audio/[stem]">) {
  const { id, stem } = await ctx.params;
  const key = Number(new URL(request.url).searchParams.get("key") ?? 0);
  if (!validId(id) || !STEMS.includes(stem as Stem)) return fail("Faixa não encontrada.", 404);
  if (!Number.isInteger(key) || Math.abs(key) > MAX_KEY) return fail("Esse tom não existe.");
  try {
    return await audio(id, stem as Stem, key);
  } catch (error) {
    console.error(error);
    return fail("Não consegui mudar o tom dessa música.", 500);
  }
}

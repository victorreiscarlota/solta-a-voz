import { CLOUD } from "@/lib/cloud";
import { fail } from "@/lib/http";
import { songFile } from "@/lib/library";
import { getSong } from "@/lib/store";
import { voiceDrawing } from "@/lib/voice-drawing";

export async function GET(_: Request, ctx: RouteContext<"/api/songs/[id]/voice">) {
  const { id } = await ctx.params;
  if (!CLOUD && getSong(id)?.step !== "ready") return fail("Música não encontrada.", 404);
  try {
    if (!CLOUD) await voiceDrawing(id);
    return await songFile(id, "voice.svg", "image/svg+xml");
  } catch (error) {
    console.error(error);
    return fail("Não consegui desenhar a voz dessa música.", 500);
  }
}

import { fail, sendFile } from "@/lib/http";
import { getSong } from "@/lib/store";
import { voiceDrawing } from "@/lib/voice-drawing";

export async function GET(_: Request, ctx: RouteContext<"/api/songs/[id]/voice">) {
  const { id } = await ctx.params;
  if (getSong(id)?.step !== "ready") return fail("Música não encontrada.", 404);
  try {
    return await sendFile(await voiceDrawing(id), "image/svg+xml");
  } catch (error) {
    console.error(error);
    return fail("Não consegui desenhar a voz dessa música.", 500);
  }
}

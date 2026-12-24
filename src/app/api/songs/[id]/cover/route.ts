import path from "node:path";
import { fail, sendFile } from "@/lib/http";
import { folder, getSong } from "@/lib/store";

export async function GET(_: Request, ctx: RouteContext<"/api/songs/[id]/cover">) {
  const { id } = await ctx.params;
  if (!getSong(id)) return fail("Música não encontrada.", 404);
  return sendFile(path.join(folder(id), "cover.jpg"), "image/jpeg");
}

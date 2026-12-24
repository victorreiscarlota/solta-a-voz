import { songFile } from "@/lib/library";

export async function GET(_: Request, ctx: RouteContext<"/api/songs/[id]/cover">) {
  return songFile((await ctx.params).id, "cover.jpg", "image/jpeg");
}

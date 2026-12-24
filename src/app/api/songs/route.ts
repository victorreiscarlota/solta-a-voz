import { fail } from "@/lib/http";
import { enqueueSong, wakeQueue } from "@/lib/queue";
import { createSong, listSongs } from "@/lib/store";

const SITES: Record<string, string> = {
  spotify: "do Spotify",
  youtube: "do YouTube",
  youtu: "do YouTube",
  deezer: "do Deezer",
  apple: "do Apple Music",
  soundcloud: "do SoundCloud",
};

/** Nome provisório, até a música ser identificada. */
function placeholder(url: string) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  const site = host.split(".").find((part) => part in SITES);
  return `Música ${site ? SITES[site] : `de ${host}`}`;
}

export async function GET() {
  wakeQueue();
  return Response.json(listSongs());
}

export async function POST(request: Request) {
  const { url, title } = await request.json();
  if (typeof url !== "string" || !URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    return fail("Isso não parece um link. Cole o endereço completo, começando com https://.");
  }
  const existing = listSongs().find((s) => s.source.kind === "link" && s.source.url === url && s.step !== "error");
  if (existing) return Response.json(existing);
  const song = await createSong({ kind: "link", url }, typeof title === "string" && title ? title : placeholder(url));
  enqueueSong(song.id);
  return Response.json(song, { status: 201 });
}

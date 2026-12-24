import * as cheerio from "cheerio";
import type { Candidate } from "./types";
import { runWorker } from "./worker";

const HEADERS = { "user-agent": "solte-a-voz/0.1" };

const get = (url: string) => fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000), cache: "no-store" });

function words(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(part|feat|ft)\b.*$/, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !["e", "and", "the", "o", "a", "os", "as"].includes(w));
}

/** Parecença entre dois nomes, de 0 a 1, pelas palavras em comum. */
function similar(a: string, b: string) {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  const common = [...x].filter((w) => y.has(w)).length;
  return (2 * common) / (x.size + y.size);
}

/** Tira "(Ao Vivo)", "- Remastered 2011", "(feat. Fulano)": atrapalham a busca. */
const plainTitle = (title: string) =>
  title.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+-\s+.*$/, "").trim() || title;

const mainArtist = (artist: string) => artist.split(/,|\bfeat\.?|\bft\.?/i)[0].trim();

interface LrclibTrack {
  id: number;
  trackName: string;
  artistName: string;
  duration: number;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

async function lrclib(title: string, artist: string, duration?: number): Promise<Candidate[]> {
  const query = new URLSearchParams({ track_name: plainTitle(title), artist_name: mainArtist(artist) });
  const tracks: LrclibTrack[] = await (await get(`https://lrclib.net/api/search?${query}`)).json();
  const distance = (t: LrclibTrack) => (duration ? Math.abs(t.duration - duration) : 0);
  const best = tracks
    .filter((t) => t.syncedLyrics || t.plainLyrics)
    .filter((t) => similar(plainTitle(t.trackName), plainTitle(title)) >= 0.6)
    .sort((a, b) => Number(!a.syncedLyrics) - Number(!b.syncedLyrics) || distance(a) - distance(b))[0];
  if (!best) return [];
  return [
    {
      source: "LRCLIB",
      url: `https://lrclib.net/api/get/${best.id}`,
      title: best.trackName,
      artist: best.artistName,
      text: (best.syncedLyrics || best.plainLyrics)!,
    },
  ];
}

interface LetrasDoc {
  t: string;
  txt: string;
  art: string;
  dns: string;
  url: string;
}

async function letras(title: string, artist: string): Promise<Candidate[]> {
  const query = new URLSearchParams({ q: `${plainTitle(title)} ${mainArtist(artist)}`, wt: "json" });
  const jsonp = await (await get(`https://solr.sscdn.co/letras/m1/?${query}`)).text();
  const docs: LetrasDoc[] = JSON.parse(jsonp.slice(jsonp.indexOf("(") + 1, jsonp.lastIndexOf(")"))).response.docs;
  const best = docs
    .filter((d) => d.t === "2" && d.url)
    .map((d) => ({ d, title: similar(d.txt, plainTitle(title)), artist: artist ? similar(d.art, mainArtist(artist)) : 1 }))
    .filter((m) => m.title >= 0.6 && m.artist >= 0.3)
    .sort((a, b) => b.title + b.artist - a.title - a.artist)[0]?.d;
  if (!best) return [];
  const url = `https://www.letras.mus.br/${best.dns}/${best.url}/`;
  const page = await get(url);
  if (!page.ok) throw new Error(`letras.mus.br respondeu ${page.status}`);
  const $ = cheerio.load(await page.text());
  const body = $(".lyric-original").first();
  body.find("br").replaceWith("\n");
  const text = body
    .find("p")
    .map((_, p) => $(p).text().trim())
    .get()
    .join("\n\n");
  return text ? [{ source: "letras.mus.br", url, title: best.txt.trim(), artist: best.art, text }] : [];
}

/** Procura a letra em todas as fontes ao mesmo tempo. Fonte fora do ar não derruba as outras. */
export async function findLyrics(title: string, artist: string, duration?: number, signal?: AbortSignal) {
  const searches = {
    LRCLIB: lrclib(title, artist, duration),
    "letras.mus.br": letras(title, artist),
    Genius: runWorker<Candidate[]>("genius", { title: plainTitle(title), artist: mainArtist(artist) }, { signal }),
  };
  const names = Object.keys(searches);
  const results = await Promise.allSettled(Object.values(searches));
  return results.flatMap((r, i) => {
    if (r.status === "fulfilled") return r.value;
    console.warn(`[letra] ${names[i]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
    return [];
  });
}

"use client";

import { Check, ChevronRight } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, sendJson } from "@/lib/api";
import type { Lyrics } from "@/lib/types";

/** As notas vêm de worker/align.py: letra certa fica entre 0,3 e 0,5; letra de outra música, perto de 0,07. */
const misfit = (score: number) => (score >= 0.25 ? null : score >= 0.15 ? "Bate só em parte com a voz" : "Não bate com a voz");

interface Names {
  title: string;
  artist: string;
}

export default function LyricsOptions(props: {
  songId: string;
  names: Names;
  lyrics: Lyrics | null;
  onNames: (names: Names) => void;
  onLyrics: (lyrics: Lyrics) => void;
}) {
  const { lyrics } = props;
  const [names, setNames] = useState(props.names);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"search" | "paste" | "choose" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(kind: NonNullable<typeof busy>, body: object) {
    setBusy(kind);
    setError(null);
    try {
      props.onLyrics(await api<Lyrics>(`/api/songs/${props.songId}/lyrics`, sendJson("PUT", body)));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (await send("search", names)) props.onNames(names);
  }

  async function paste(event: FormEvent) {
    event.preventDefault();
    if (await send("paste", { text })) setText("");
  }

  const field = "w-full rounded-lg bg-raised px-3 py-2 outline-soft placeholder:text-soft focus-visible:outline-2";
  const button = "mt-3 h-10 rounded-lg bg-raised px-4 font-medium transition-colors duration-150 hover:bg-line disabled:opacity-50";
  const found = !!lyrics?.candidates.length;

  return (
    <section className="mt-4 border-t border-line pt-4">
      <h3 className="text-sm text-muted">Letra</h3>

      {error && (
        <p role="alert" className="mt-2 text-error">
          {error}
        </p>
      )}

      {found && (
        <ul className="mt-1">
          {lyrics.candidates.map((c, i) => (
            <li key={c.source} className="flex min-h-11 gap-3">
              <button
                disabled={!!busy}
                aria-pressed={i === lyrics.chosen}
                onClick={() => i !== lyrics.chosen && send("choose", { choose: i })}
                className="group flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-soft transition-colors duration-150 group-hover:text-text group-aria-pressed:text-text">{c.source}</span>
                  {misfit(c.score) && <span className="block text-sm text-muted">{misfit(c.score)}</span>}
                </span>
                <Check size={18} strokeWidth={1.5} aria-hidden className="shrink-0 text-accent opacity-0 group-aria-pressed:opacity-100" />
              </button>
              {c.url && (
                <a href={c.url} aria-label={`Abrir no ${c.source}`} target="_blank" rel="noreferrer" className="self-center text-sm text-soft underline underline-offset-4 transition-colors duration-150 hover:text-text">
                  Abrir
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <Drawer title="Procurar pelo nome" open={!found}>
        <form onSubmit={search}>
          <label className="block text-sm text-soft">
            Nome
            <input required className={`${field} mt-1 text-text`} value={names.title} onChange={(e) => setNames({ ...names, title: e.target.value })} />
          </label>
          <label className="mt-3 block text-sm text-soft">
            Artista
            <input className={`${field} mt-1 text-text`} value={names.artist} onChange={(e) => setNames({ ...names, artist: e.target.value })} />
          </label>
          <button disabled={!!busy} className={button}>
            {busy === "search" ? "Procurando…" : "Procurar"}
          </button>
        </form>
      </Drawer>

      <Drawer title="Colar a letra">
        <form onSubmit={paste}>
          <textarea
            required
            rows={6}
            aria-label="Letra da música"
            className={`${field} block`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Uma frase por linha. O tempo de cada palavra é descoberto pela voz."
          />
          <button disabled={!!busy} className={button}>
            {busy === "paste" ? "Encaixando…" : "Encaixar na música"}
          </button>
        </form>
      </Drawer>
    </section>
  );
}

/** Um de cada vez: abrir uma gaveta fecha a outra. */
function Drawer(props: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details name="letra" open={props.open} className="group/drawer">
      <summary className="flex h-11 list-none items-center justify-between rounded-lg text-soft transition-colors duration-150 group-open/drawer:text-text hover:text-text [&::-webkit-details-marker]:hidden">
        {props.title}
        <ChevronRight size={18} strokeWidth={1.5} aria-hidden className="transition-transform duration-150 group-open/drawer:rotate-90" />
      </summary>
      <div className="pt-1 pb-4">{props.children}</div>
    </details>
  );
}

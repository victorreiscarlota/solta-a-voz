"use client";

import { Link2, Play, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { api, clock, sendJson } from "@/lib/api";
import { useCoverColor } from "@/lib/cover-color";
import type { SearchResult, Song, Step } from "@/lib/types";
import Wordmark from "./wordmark";

/** Texto de cada etapa e o trecho do preparo (de 0 a 1) que ela ocupa. */
const STEPS: Record<Step, { text: string; from: number; to: number }> = {
  queued: { text: "Na fila", from: 0, to: 0 },
  resolve: { text: "Buscando a música", from: 0, to: 0.2 },
  separate: { text: "Tirando a voz", from: 0.2, to: 0.7 },
  align: { text: "Encaixando a letra", from: 0.7, to: 1 },
  ready: { text: "", from: 1, to: 1 },
  error: { text: "", from: 0, to: 0 },
};

const ACCEPT = "audio/*,video/*,.mp3,.wav,.flac,.m4a,.ogg,.opus,.aac,.wma";
const ICON = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const;
const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text);

/** Em `cloud`, o site publicado, só dá para escolher e cantar: as músicas são preparadas no computador. */
export default function Home({ initialSongs, cloud }: { initialSongs: Song[]; cloud: boolean }) {
  const [songs, setSongs] = useState(initialSongs);
  const [text, setText] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const working = songs.some((s) => s.step !== "ready" && s.step !== "error");

  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => {
      api<Song[]>("/api/songs").then(setSongs, () => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [working]);

  async function attempt(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const refresh = async () => setSongs(await api<Song[]>("/api/songs"));

  const addLink = (url: string, title?: string) =>
    attempt("Adicionando…", async () => {
      await api<Song>("/api/songs", sendJson("POST", { url, title }));
      setText("");
      setResults(null);
      await refresh();
    });

  const addFiles = (files: Iterable<File>) =>
    attempt("Enviando…", async () => {
      for (const file of files) {
        await api(`/api/songs/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
      }
      await refresh();
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    if (isLink(value)) return void addLink(value);
    void attempt("Procurando…", async () => {
      setResults(await api<SearchResult[]>(`/api/search?q=${encodeURIComponent(value)}`));
    });
  }

  return (
    <main
      className={`mx-auto flex min-h-dvh max-w-[680px] flex-col px-4 pb-20 ${songs.length ? "pt-16 sm:pt-[20dvh]" : "pt-[34dvh]"}`}
      onDragOver={(e) => {
        if (cloud) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node) || setDragging(false)}
      onDrop={(e) => {
        if (cloud) return;
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) void addFiles([...e.dataTransfer.files]);
        else if (isLink(e.dataTransfer.getData("text"))) void addLink(e.dataTransfer.getData("text"));
      }}
    >
      <Wordmark />

      {!cloud && (
        <>
          <form
            onSubmit={submit}
            className="mt-5 flex h-13 shrink-0 items-center rounded-xl border border-line bg-raised p-1 outline-offset-2 outline-soft has-[input:focus-visible]:outline-2"
          >
            {/* O ícone mostra se o app entendeu um link ou vai procurar pelo nome */}
            <span className="ml-3 shrink-0 text-muted">{isLink(text.trim()) ? <Link2 {...ICON} /> : <Search {...ICON} />}</span>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Link ou nome da música"
              placeholder="Link ou nome da música"
              autoComplete="off"
              className="h-full min-w-0 flex-1 px-3 outline-none placeholder:text-soft"
            />
            <button
              disabled={!!busy}
              className={`h-full rounded-lg bg-accent px-4 font-medium text-bg transition-[background-color,opacity] duration-150 hover:opacity-90 disabled:bg-transparent disabled:text-soft ${text.trim() || busy ? "" : "invisible"}`}
            >
              {busy ?? (isLink(text.trim()) ? "Preparar" : "Procurar")}
            </button>
          </form>

          <p className="mt-3 text-sm text-balance text-muted">
            Spotify, YouTube, Deezer, Apple Music, SoundCloud ou{" "}
            <button
              type="button"
              onClick={() => picker.current?.click()}
              className="text-soft underline underline-offset-4 transition-colors duration-150 hover:text-text"
            >
              um arquivo
            </button>
          </p>
          <input
            ref={picker}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void addFiles(files);
            }}
          />
        </>
      )}

      {error && (
        <p role="alert" className="mt-4 text-error">
          {error}
        </p>
      )}

      {results && <Results results={results} disabled={!!busy} onPick={(r) => addLink(r.url, r.title)} />}

      {songs.length > 0 && (
        <section className="mt-12">
          <h2 className="text-sm text-muted">Suas músicas</h2>
          <ul className="-mx-2 mt-2">
            {songs.map((song) => (
              <Row key={song.id} song={song} cloud={cloud} onChange={refresh} onError={setError} />
            ))}
          </ul>
        </section>
      )}

      {cloud && (
        <p className="mt-6 text-sm text-balance text-muted">
          {!songs.length && "Nenhuma música por aqui. "}
          Músicas novas entram pelo app instalado no seu computador, em{" "}
          <a href="http://localhost:3000" className="text-soft underline underline-offset-4 transition-colors duration-150 hover:text-text">
            localhost:3000
          </a>
        </p>
      )}

      {dragging && <div className="pointer-events-none fixed inset-0 z-10 grid place-content-center bg-bg/95 text-2xl font-medium">Solte o arquivo aqui</div>}
    </main>
  );
}

function Results(props: { results: SearchResult[]; disabled: boolean; onPick: (r: SearchResult) => void }) {
  if (!props.results.length) {
    return <p className="mt-12 text-soft">Nada com esse nome. Tente juntar o nome do artista.</p>;
  }
  return (
    <section className="mt-12">
      <h2 className="text-sm text-muted">Qual delas?</h2>
      <ul className="-mx-2 mt-2">
        {props.results.map((r) => (
          <li key={r.url}>
            <button
              disabled={props.disabled}
              onClick={() => props.onPick(r)}
              className="flex h-16 w-full items-center gap-4 rounded-xl px-2 text-left transition-colors duration-150 hover:bg-raised"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.cover} alt="" className="size-12 shrink-0 rounded-sm bg-raised object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.title}</span>
                <span className="block truncate text-sm text-soft">{r.channel.replace(/ - Topic$/, "")}</span>
              </span>
              <span className="w-10 text-right text-sm text-muted tabular-nums">{clock(r.duration)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Row(props: { song: Song; cloud: boolean; onChange: () => Promise<void>; onError: (message: string) => void }) {
  const { song } = props;
  const [confirming, setConfirming] = useState(false);
  const cover = song.hasCover ? `/api/songs/${song.id}/cover` : null;
  const color = useCoverColor(cover);
  const ready = song.step === "ready";
  const failed = song.step === "error";
  const step = STEPS[song.step];
  const done = Math.round((step.from + (step.to - step.from) * song.progress) * 100);

  const send = (init: RequestInit) =>
    api(`/api/songs/${song.id}`, init)
      .then(props.onChange)
      .catch((e: Error) => props.onError(e.message));

  const title = (
    <span
      className={`block w-fit max-w-full truncate font-medium ${ready || failed ? "" : "paint paint-title"}`}
      style={{ "--fill": `${done}%` } as CSSProperties}
    >
      {song.title}
    </span>
  );
  const quiet = "underline underline-offset-4 transition-colors duration-150";

  return (
    <li
      style={color ? ({ "--color-accent": color } as CSSProperties) : undefined}
      className="group relative flex min-h-16 items-center gap-4 rounded-xl px-2 py-2 transition-colors duration-150 has-[a:hover]:bg-raised">
      <span aria-hidden className="relative grid size-12 shrink-0 place-content-center overflow-hidden rounded-sm bg-raised text-muted uppercase">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="size-12 object-cover" />
        ) : (
          song.title[0]
        )}
        {ready && (
          <span className="absolute inset-0 grid place-content-center bg-bg/60 text-text opacity-0 transition-opacity duration-150 group-has-[a:hover]:opacity-100">
            <Play {...ICON} fill="currentColor" />
          </span>
        )}
      </span>

      <div className="min-w-0 flex-1">
        {ready ? (
          <Link href={`/cantar/${song.id}`} className="block outline-none after:absolute after:inset-0 after:rounded-xl after:outline-soft focus-visible:after:outline-2">
            {title}
          </Link>
        ) : (
          title
        )}
        {failed ? (
          <p className="text-sm text-error">
            {song.error}{" "}
            <button onClick={() => send(sendJson("PATCH", { retry: true }))} className={`${quiet} text-text`}>
              Tentar de novo
            </button>
          </p>
        ) : (
          <p className="truncate text-sm text-soft" role={ready ? undefined : "status"}>
            {ready ? song.artist : step.text}
          </p>
        )}
      </div>

      {confirming ? (
        <span className="relative flex gap-4 text-sm">
          <button autoFocus onClick={() => send({ method: "DELETE" })} className={quiet}>
            Apagar
          </button>
          <button onClick={() => setConfirming(false)} className={`${quiet} text-soft hover:text-text`}>
            Manter
          </button>
        </span>
      ) : (
        <>
          {ready && (
            <span
              aria-hidden
              className={`h-6 w-16 shrink-0 bg-accent transition-opacity duration-150 sm:w-44 ${color === undefined ? "opacity-0" : "opacity-60 group-has-[a:hover]:opacity-100"}`}
              style={{ mask: `url(/api/songs/${song.id}/voice) center / 100% 100%` }}
            />
          )}
          <span className={`w-10 text-right text-sm text-muted tabular-nums ${ready ? "max-sm:hidden" : ""} ${props.cloud ? "" : "transition-opacity duration-150 pointer-fine:group-hover:opacity-0 pointer-fine:group-has-[button:focus-visible]:opacity-0"}`}>
            {ready ? clock(song.duration ?? 0) : !failed && song.step !== "queued" && `${done}%`}
          </span>
          {/* Com mouse, o X entra no lugar da duração só na linha em que ele está */}
          {!props.cloud && (
            <button
              aria-label={`Apagar ${song.title}`}
              onClick={() => setConfirming(true)}
              className="relative -mr-2 grid size-8 place-content-center rounded-lg text-muted pointer-fine:absolute pointer-fine:right-2 transition-[color,opacity] duration-150 hover:text-text pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100"
            >
              <X {...ICON} />
            </button>
          )}
        </>
      )}
    </li>
  );
}

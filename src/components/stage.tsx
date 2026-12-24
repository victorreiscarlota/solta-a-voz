"use client";

import { ChevronLeft, Maximize, Mic, Minus, Pause, Play, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api, clock, sendJson } from "@/lib/api";
import { useCoverColor } from "@/lib/cover-color";
import { barHits } from "@/lib/judge";
import { Player, type Volumes } from "@/lib/player";
import { recall, remember } from "@/lib/storage";
import type { Lyrics, Song } from "@/lib/types";
import { useGrade } from "@/lib/use-grade";
import { barsPath, voiceLevels, voiceShape, wordForce } from "@/lib/voice";
import LyricsOptions from "./lyrics-options";
import LyricsView from "./lyrics-view";
import Result from "./result";

const MAX_KEY = 6;
/** Barras do desenho da voz; no celular são menos, para não virar um borrão. */
const BARS = 160;
const ICON = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const;
const ICON_BUTTON =
  "grid size-10 shrink-0 place-content-center rounded-lg text-soft transition-colors duration-150 hover:bg-raised hover:text-text disabled:pointer-events-none disabled:opacity-40";

/** No começo, só o instrumental. A escolha vale para todas as músicas. */
const VOLUMES: Volumes = { instrumental: 1, vocals: 0 };
const NO_MICROPHONE = "off";

const signed = (n: number, digits = 0) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(digits).replace(".", ",");

/** Em `cloud`, o site publicado, a música não pode ser alterada: o atraso da letra fica guardado em cada aparelho. */
export default function Stage(props: { song: Song; initialLyrics: Lyrics | null; cloud: boolean }) {
  const { song, cloud } = props;
  const [names, setNames] = useState({ title: song.title, artist: song.artist });
  const [lyrics, setLyrics] = useState(props.initialLyrics);
  const [offset, setOffset] = useState(() => (cloud ? recall(`offset:${song.id}`, song.offset) : song.offset));
  const [volumes, setVolumes] = useState(() => recall("volumes", VOLUMES));
  const [key, setKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [waitingSound, setWaitingSound] = useState(false);
  const [waitingMic, setWaitingMic] = useState(false);
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [best, setBest] = useState<number | null>(null);
  const [levels, setLevels] = useState<Float32Array | null>(null);
  const [bars, setBars] = useState(BARS);
  const [panel, setPanel] = useState(false);
  const [idle, setIdle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const chosen = lyrics?.candidates[lyrics.chosen];
  const { listening, grade, microphones, microphone, listen, stop, reset } = useGrade(player, playing, chosen?.lines);

  const getTime = useCallback(() => player.current?.time ?? 0, []);

  useEffect(() => {
    const p = new Player(song.id);
    player.current = p;
    p.onChange = () => {
      setPlaying(p.playing);
      if (!p.playing) return;
      setStarted(true);
      setEnded(false);
    };
    p.onEnd = () => {
      setEnded(true);
      setBest(recall(`best:${song.id}`, null));
    };
    p.load(0).then(
      (vocals) => {
        if (!vocals) return;
        setLevels(voiceLevels(vocals));
        setLoading(false);
      },
      (e: Error) => {
        if (player.current !== p) return;
        setLoading(false);
        setError(e.message);
      },
    );
    return () => {
      player.current = null;
      p.dispose();
    };
  }, [song.id]);

  useEffect(() => player.current?.setVolumes(volumes), [volumes, song.id]);

  useEffect(() => {
    const fit = () => setBars(Math.min(BARS, Math.round(innerWidth / 5)));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const coverUrl = song.hasCover ? `/api/songs/${song.id}/cover` : null;
  const color = useCoverColor(coverUrl);

  const play = useCallback(async () => {
    setError(null);
    // Quase sempre o som liga na hora; o aviso só aparece quando demora.
    const slow = setTimeout(() => setWaitingSound(true), 400);
    try {
      await player.current?.play();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearTimeout(slow);
      setWaitingSound(false);
    }
  }, []);

  const toggle = useCallback(() => {
    if (player.current?.playing) player.current.pause();
    else void play();
  }, [play]);

  const restart = () => {
    reset();
    player.current?.seek(0);
    void play();
  };

  /** Abre o microfone; devolve se conseguiu. */
  async function openMicrophone(id: string) {
    setError(null);
    setWaitingMic(true);
    try {
      await listen(id);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setWaitingMic(false);
    }
  }

  function changeVolumes(next: Volumes) {
    setVolumes(next);
    remember("volumes", next);
  }

  function changeKey(next: number) {
    setKey(next);
    setLoading(true);
    setError(null);
    player.current?.load(next).then(
      (done) => done && setLoading(false),
      (e: Error) => {
        setLoading(false);
        setError(e.message);
      },
    );
  }

  function changeOffset(next: number) {
    const value = Math.round(next * 10) / 10;
    setOffset(value);
    if (cloud) return remember(`offset:${song.id}`, value);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      api(`/api/songs/${song.id}`, sendJson("PATCH", { offset: value })).catch((e: Error) => setError(e.message));
    }, 400);
  }

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || target.closest("input:not([type=range]), textarea, select")) return;
      const p = player.current;
      if (e.code === "Space" && !target.closest("button, a")) toggle();
      else if (e.code === "ArrowLeft" && target.tagName !== "INPUT") p?.seek(p.time - 5);
      else if (e.code === "ArrowRight" && target.tagName !== "INPUT") p?.seek(p.time + 5);
      else if (e.code === "KeyF") fullscreen();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, fullscreen]);

  // Cantando, os controles somem e a tela não apaga.
  useEffect(() => {
    if (!playing || panel) return;
    let timer = setTimeout(() => setIdle(true), 3000);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3000);
    };
    const events = ["pointermove", "pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    const lock = navigator.wakeLock?.request("screen").catch(() => null);
    return () => {
      clearTimeout(timer);
      setIdle(false);
      events.forEach((e) => window.removeEventListener(e, wake));
      void lock?.then((l) => l?.release());
    };
  }, [playing, panel]);

  const shape = useMemo(() => (levels ? voiceShape(levels, bars) : []), [levels, bars]);
  const force = useMemo(() => (levels && chosen ? wordForce(chosen.lines, levels) : null), [levels, chosen]);
  const chrome = `transition-opacity duration-300 ${idle ? "opacity-0" : ""}`;
  const status = loading ? (key || started ? "Mudando o tom…" : "Carregando…") : waitingMic ? "Esperando o microfone…" : waitingSound ? "Ligando o som…" : null;
  const cover = (!started || ended) && !panel;
  const failed = !loading && !levels;
  const result = cover && ended && grade?.enough ? grade : null;

  useEffect(() => {
    if (result) remember(`best:${song.id}`, Math.max(best ?? 0, result.score));
  }, [result, best, song.id]);

  return (
    <div
      ref={root}
      // Clique de mouse solta o foco do botão; senão o espaço o apertaria de novo em vez de pausar.
      onClick={(e) => e.detail > 0 && (e.target as HTMLElement).closest("button")?.blur()}
      style={color ? ({ "--color-accent": color } as CSSProperties) : undefined}
      className={`stage fixed inset-0 flex flex-col overflow-hidden bg-bg transition-colors duration-500 ${idle ? "cursor-none" : ""} ${panel ? "max-sm:pb-[55dvh] sm:pr-[340px]" : ""}`}
    >
      <header className={`z-10 flex h-16 shrink-0 items-center gap-2 px-3 ${chrome}`}>
        <Link href="/" aria-label="Voltar para suas músicas" className={ICON_BUTTON}>
          <ChevronLeft {...ICON} />
        </Link>
        {/* Antes de começar, o nome já está no meio da tela */}
        <div className={`flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-300 ${cover && !result ? "opacity-0" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {coverUrl && <img src={coverUrl} alt="" className="size-9 shrink-0 rounded-md object-cover" />}
          <div className="min-w-0 leading-5">
            <h1 className="truncate font-medium">{names.title}</h1>
            <p className="truncate text-sm text-soft">{names.artist}</p>
          </div>
        </div>
        {/* Com poucas palavras a nota ainda pula demais para dizer alguma coisa */}
        {grade && grade.measured >= 5 && !cover && (
          <p className="text-soft tabular-nums sm:px-3">
            <span className="max-sm:sr-only">Nota </span>
            <span className="text-text">{grade.score}</span>
          </p>
        )}
        <button
          onClick={() => setPanel(!panel)}
          aria-expanded={panel}
          className={`h-10 rounded-lg px-3 text-soft transition-colors duration-150 hover:bg-raised hover:text-text ${panel ? "invisible" : ""}`}
        >
          Ajustes
        </button>
        <button onClick={fullscreen} aria-label="Tela cheia" className={ICON_BUTTON}>
          <Maximize {...ICON} />
        </button>
      </header>

      <div className={`relative min-h-0 flex-1 ${listening ? "judged" : ""}`} onClick={() => !panel && !loading && !cover && toggle()}>
        {chosen ? (
          <LyricsView key={chosen.source} lines={chosen.lines} force={force} hits={grade?.words} offset={offset} getTime={getTime} />
        ) : (
          <div className="grid h-full place-content-center justify-items-center gap-2 px-6 text-center">
            <p className="text-2xl font-medium">{song.instrumental ? "Só instrumental" : "Sem letra"}</p>
            <p className="max-w-[46ch] text-soft">
              {song.instrumental
                ? "Não ouvi ninguém cantando nessa música."
                : "Não achei a letra em nenhum site. Abra “Ajustes” para corrigir o nome ou colar a sua."}
            </p>
          </div>
        )}

        {grade?.deaf && !cover && (
          <p role="status" className="absolute inset-x-0 bottom-0 bg-bg px-6 py-3 text-center text-balance text-soft">
            Não estou ouvindo você. Confira o microfone em Ajustes
          </p>
        )}

        {cover && (
          <div className="absolute inset-0 grid place-content-center justify-items-center bg-bg px-6 text-center">
            {result ? (
              <Result grade={result} best={best} shape={shape} />
            ) : (
              <>
                {/* A voz da música atravessa a tela por trás da capa; ao cantar, ela vira a linha do tempo */}
                <div className="relative mb-6 grid h-44 place-content-center short:mb-3 short:h-24">
                  <svg
                    viewBox={`0 0 ${shape.length || 1} 24`}
                    preserveAspectRatio="none"
                    className={`absolute left-1/2 h-full w-screen -translate-x-1/2 transition-opacity duration-500 ${shape.length ? "opacity-30" : "opacity-0"} ${coverUrl ? "voice-behind-cover" : ""}`}
                    aria-hidden
                  >
                    <path d={barsPath(shape)} stroke="var(--color-accent)" strokeWidth="0.4" />
                  </svg>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {coverUrl && <img src={coverUrl} alt="" className="relative size-44 rounded-xl object-cover short:size-24" />}
                </div>
                <p className="text-[28px] leading-9 font-medium text-balance">{names.title}</p>
                <p className="mt-1 text-soft">{names.artist}</p>
                {ended && listening && <p className="mt-4 text-balance text-soft">Para ganhar nota, cante pelo menos metade da música</p>}
              </>
            )}
            {error && (
              <p role="alert" className="mt-4 text-balance text-error">
                {error}
              </p>
            )}
            <div className="mt-6 flex h-11 items-center gap-2 short:mt-4">
              {status ? (
                <p className="text-muted">{status}</p>
              ) : (
                <button
                  onClick={failed ? () => location.reload() : ended ? restart : toggle}
                  className="h-11 rounded-lg bg-accent px-6 font-medium text-bg transition-[background-color,opacity,transform] duration-150 hover:opacity-90 active:scale-[0.98]"
                >
                  {failed ? "Tentar de novo" : ended ? "Cantar de novo" : "Cantar"}
                </button>
              )}
              {!status && !failed && !ended && !song.instrumental && (
                <button
                  onClick={async () => (await openMicrophone(microphone)) && toggle()}
                  className="flex h-11 items-center gap-2 rounded-lg px-4 text-soft transition-colors duration-150 hover:bg-raised hover:text-text"
                >
                  <Mic {...ICON} />
                  Valendo nota
                </button>
              )}
              {ended && (
                <Link href="/" className="flex h-11 items-center rounded-lg px-4 text-soft transition-colors duration-150 hover:bg-raised hover:text-text">
                  Escolher outra
                </Link>
              )}
            </div>
          </div>
        )}
      </div>

      {error && !cover && (
        <p role="alert" className="z-10 px-6 py-2 text-center text-error">
          {error}
        </p>
      )}

      <footer className={`relative z-10 flex h-18 shrink-0 items-center gap-3 px-3 ${chrome} ${cover ? "invisible" : ""}`}>
        {status && !cover && (
          <p role="status" className="absolute inset-x-0 -top-4 text-center text-sm text-soft">
            {status}
          </p>
        )}
        <button onClick={toggle} disabled={!levels || loading} aria-label={playing ? "Pausar" : "Tocar"} className={`${ICON_BUTTON} text-text`}>
          {playing ? <Pause {...ICON} fill="currentColor" /> : <Play {...ICON} fill="currentColor" />}
        </button>
        <Timeline shape={shape} hits={listening && grade ? barHits(grade.hits, shape.length) : undefined} getTime={getTime} getDuration={() => player.current?.duration ?? 0} onSeek={(t) => player.current?.seek(t)} />
      </footer>

      {/* No celular o painel fica embaixo, para a letra continuar à vista */}
      {panel && (
        <aside
          aria-label="Ajustes"
          className="absolute inset-x-0 bottom-0 z-20 h-[55dvh] overflow-y-auto border-t border-line bg-panel px-5 pb-6 sm:top-0 sm:left-auto sm:h-auto sm:w-[340px] sm:border-t-0 sm:border-l"
        >
          <div className="sticky top-0 z-10 -mx-5 flex h-16 items-center justify-between bg-panel px-5">
            <h2 className="font-medium">Ajustes</h2>
            <button autoFocus onClick={() => setPanel(false)} aria-label="Fechar" className={`${ICON_BUTTON} -mr-2.5`}>
              <X {...ICON} />
            </button>
          </div>

          <Volume label="Música" value={volumes.instrumental} onChange={(instrumental) => changeVolumes({ ...volumes, instrumental })} />
          <Volume label="Voz guia" value={volumes.vocals} onChange={(vocals) => changeVolumes({ ...volumes, vocals })} />
          {!song.instrumental && (
            <label className="flex h-12 items-center justify-between gap-4">
              Microfone
              <select
                disabled={waitingMic}
                value={listening ? microphone : NO_MICROPHONE}
                onChange={(e) => (e.target.value === NO_MICROPHONE ? stop() : void openMicrophone(e.target.value))}
                className="h-9 w-44 truncate rounded-lg bg-raised px-2 text-soft outline-soft transition-colors duration-150 hover:text-text focus-visible:outline-2"
              >
                <option value={NO_MICROPHONE}>Desligado</option>
                <option value="">Padrão</option>
                {microphones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Stepper
            label="Tom"
            value={signed(key)}
            down="Meio tom abaixo"
            up="Meio tom acima"
            onDown={key > -MAX_KEY ? () => changeKey(key - 1) : undefined}
            onUp={key < MAX_KEY ? () => changeKey(key + 1) : undefined}
          />
          {chosen && (
            <Stepper
              label="Atraso da letra"
              value={`${signed(offset, 1)} s`}
              down="Adiantar a letra"
              up="Atrasar a letra"
              onDown={() => changeOffset(offset - 0.1)}
              onUp={() => changeOffset(offset + 0.1)}
            />
          )}

          {!cloud && <LyricsOptions songId={song.id} names={names} lyrics={lyrics} onNames={setNames} onLyrics={setLyrics} />}
        </aside>
      )}
    </div>
  );
}

function Volume(props: { label: string; value: number; onChange: (value: number) => void }) {
  const percent = `${Math.round(props.value * 100)}%`;
  return (
    <label className="flex h-12 items-center">
      <span className="flex-1">{props.label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={props.value}
        aria-valuetext={percent}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="slider w-36"
        style={{ "--value": percent } as CSSProperties}
      />
      <span aria-hidden className="w-14 text-right text-soft tabular-nums">
        {percent}
      </span>
    </label>
  );
}

function Stepper(props: { label: string; value: ReactNode; down: string; up: string; onDown?: () => void; onUp?: () => void }) {
  return (
    <div className="flex h-12 items-center">
      <span className="flex-1">{props.label}</span>
      <button className={ICON_BUTTON} aria-label={props.down} onClick={props.onDown} disabled={!props.onDown}>
        <Minus {...ICON} />
      </button>
      <span className="w-14 text-center text-soft tabular-nums">{props.value}</span>
      <button className={`${ICON_BUTTON} -mr-2.5`} aria-label={props.up} onClick={props.onUp} disabled={!props.onUp}>
        <Plus {...ICON} />
      </button>
    </div>
  );
}

/** Linha do tempo desenhada com o volume da voz: os vazios são os trechos sem canto. Valendo nota, a cor marca os acertos. */
function Timeline(props: { shape: number[]; hits?: boolean[]; getTime: () => number; getDuration: () => number; onSeek: (t: number) => void }) {
  const { shape, hits, getTime, getDuration, onSeek } = props;
  const played = useRef<SVGRectElement>(null);
  const now = useRef<HTMLSpanElement>(null);
  const total = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const [time, duration] = [getTime(), getDuration()];
      played.current?.setAttribute("width", `${duration ? (time / duration) * 100 : 0}%`);
      if (now.current) now.current.textContent = clock(time);
      if (total.current) total.current.textContent = clock(duration);
      if (input.current) {
        input.current.max = String(duration);
        input.current.value = String(time);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [getTime, getDuration]);

  const bars = barsPath(shape);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 pr-2 text-sm text-muted tabular-nums">
      <span ref={now} className="w-10 text-right">
        0:00
      </span>
      <div className="relative h-10 flex-1 rounded-sm outline-soft has-[:focus-visible]:outline-2">
        <svg viewBox={`0 0 ${shape.length || 1} 24`} preserveAspectRatio="none" className="absolute inset-x-0 top-2 h-6 w-full" aria-hidden>
          <clipPath id="played">
            <rect ref={played} height="24" width="0" />
          </clipPath>
          <path d={bars} stroke="var(--color-text)" strokeOpacity="0.25" strokeWidth="0.4" />
          <path d={bars} stroke={hits ? "var(--color-soft)" : "var(--color-accent)"} strokeWidth="0.4" clipPath="url(#played)" />
          {hits && <path d={barsPath(shape, hits)} stroke="var(--color-accent)" strokeWidth="0.4" clipPath="url(#played)" />}
        </svg>
        <input
          ref={input}
          type="range"
          min={0}
          step={0.1}
          defaultValue={0}
          aria-label="Posição na música"
          onChange={(e) => onSeek(Number(e.target.value))}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </div>
      <span ref={total} className="w-10">
        0:00
      </span>
    </div>
  );
}

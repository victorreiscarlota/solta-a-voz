"use client";

import { useEffect, useRef, useState } from "react";
import type { Line } from "@/lib/types";
import { letterStyle } from "@/lib/voice";

/** A linha entra em cena um pouco antes da hora, para dar tempo de ler. */
const LEAD = 0.6;
/** Pausa a partir da qual vale contar "3, 2, 1" antes da próxima linha. */
const LONG_PAUSE = 4;
const COUNT = 3;

function lineAt(lines: Line[], time: number) {
  let low = -1;
  let high = lines.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lines[mid].start - LEAD <= time) low = mid;
    else high = mid - 1;
  }
  return low;
}

const hasPause = (lines: Line[], i: number) => lines[i].start - (i ? lines[i - 1].end : 0) >= LONG_PAUSE;

export default function LyricsView(props: {
  lines: Line[];
  force: number[][] | null;
  /** Valendo nota: quais palavras saíram no tom */
  hits?: (boolean | null)[][];
  offset: number;
  getTime: () => number;
}) {
  const { lines, force, hits, offset, getTime } = props;
  const [active, setActive] = useState(-1);
  const [shift, setShift] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);

  // A pintura das palavras muda a cada quadro, então vai direto no DOM.
  useEffect(() => {
    let frame = 0;
    let last = -2;
    const rows = [...list.current!.children] as HTMLElement[];
    const words = rows.map((row) => [...row.querySelectorAll<HTMLElement>(".paint")]);

    const paint = (i: number, time: number) =>
      lines[i].words.forEach((w, j) => {
        const done = (time - w.start) / Math.max(w.end - w.start, 0.05);
        words[i][j].style.setProperty("--fill", `${Math.min(Math.max(done, 0), 1) * 100}%`);
      });

    const draw = () => {
      const time = getTime() - offset;
      const current = lineAt(lines, time);
      if (current !== last) {
        last = current;
        setActive(current);
        lines.forEach((_, i) => i !== current && paint(i, i < current ? Infinity : -Infinity));
      }
      if (current >= 0) paint(current, time);
      if (current > 0) paint(current - 1, time); // o fim da anterior pode invadir a atual
      const next = lines[current + 1] ? current + 1 : -1;
      rows.forEach((row, i) => {
        if (!row.dataset.pause) return;
        const left = i === next || i === current ? Math.ceil(lines[i].start - time) : 0;
        row.dataset.count = String(left > 0 && left <= COUNT ? left : 0);
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [lines, offset, getTime]);

  // Mantém a linha atual um pouco acima do meio da tela.
  useEffect(() => {
    const place = () => {
      const row = list.current?.children[Math.max(active, 0)] as HTMLElement | undefined;
      if (row && box.current) setShift(box.current.clientHeight * 0.4 - row.offsetTop - row.clientHeight / 2);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box.current!);
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, [active, lines]);

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(transparent,#000_16%,#000_80%,transparent)]">
      <ol
        ref={list}
        className="relative px-5 transition-transform duration-300 ease-out sm:px-[8vw]"
        style={{ transform: `translateY(${shift}px)` }}
      >
        {lines.map((line, i) => (
          <li
            key={i}
            data-pause={hasPause(lines, i) || undefined}
            className={`group relative py-[0.4em] text-center text-[clamp(1.625rem,min(3.2vw,6dvh),3.75rem)] leading-[1.3] text-balance transition-opacity duration-300 ${
              i === active ? "" : i < active ? "opacity-25" : i <= Math.max(active, 0) + 2 ? "opacity-85" : "opacity-30"
            }`}
          >
            {hasPause(lines, i) && (
              <span aria-hidden className="mb-3 flex h-2 justify-center gap-2 *:size-2 *:rounded-full *:bg-accent *:opacity-0">
                <i className="group-data-[count=1]:opacity-100 group-data-[count=2]:opacity-100 group-data-[count=3]:opacity-100" />
                <i className="group-data-[count=2]:opacity-100 group-data-[count=3]:opacity-100" />
                <i className="group-data-[count=3]:opacity-100" />
              </span>
            )}
            {line.words.map((word, j) => (
              <span key={j}>
                <span className="paint" data-hit={hits?.[i]?.[j] ?? undefined} style={letterStyle(force?.[i][j] ?? 0.5)}>
                  {word.text}
                </span>{" "}
              </span>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

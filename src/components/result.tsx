"use client";

import { useEffect, useState } from "react";
import { barHits, type Grade } from "@/lib/judge";
import { barsPath, letterStyle } from "@/lib/voice";

const REVEAL = 1200;

/** A nota no fim da música, com o peso que a voz ganhou, sobre a onda colorida só onde houve acerto. `best` é a melhor de antes. */
export default function Result(props: { grade: Grade; best: number | null; shape: number[] }) {
  const { grade, best, shape } = props;
  const [shown, setShown] = useState(0);
  const hits = barHits(grade.hits, shape.length);

  // A onda passa da esquerda para a direita, como a música, e a nota sobe junto.
  useEffect(() => {
    const from = performance.now();
    const length = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : REVEAL;
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(Math.max((now - from) / length, 0), 1);
      setShown(1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <p className="text-soft">Sua nota</p>
      {/* No celular o número cobriria a onda, então ela fica embaixo dele */}
      <div className="relative grid place-content-center sm:h-36 short:h-24 max-sm:mb-5">
        <svg
          viewBox={`0 0 ${shape.length} 24`}
          preserveAspectRatio="none"
          className="voice-behind-cover max-sm:order-1 max-sm:h-14 max-sm:w-[calc(100vw-48px)] max-sm:mask-none! sm:absolute sm:top-1/2 sm:left-1/2 sm:h-28 sm:w-screen sm:-translate-1/2 short:h-20"
          aria-hidden
        >
          <clipPath id="reveal">
            <rect height="24" width={shape.length * shown} />
          </clipPath>
          <path d={barsPath(shape)} stroke="var(--color-text)" strokeOpacity="0.15" strokeWidth="0.4" />
          <path d={barsPath(shape, hits)} stroke="var(--color-accent)" strokeOpacity="0.8" strokeWidth="0.4" clipPath="url(#reveal)" />
        </svg>
        <p aria-hidden className="relative text-[128px] leading-none text-accent tabular-nums short:text-[80px]" style={letterStyle(grade.score / 100)}>
          {Math.round(grade.score * shown)}
        </p>
        <p role="status" className="sr-only">
          Nota {grade.score} de 100
        </p>
      </div>
      {grade.measured > 0 && (
        <p>
          {grade.right} de {grade.measured} palavras no tom
        </p>
      )}
      {best !== null && (
        <p className="mt-1 text-soft">{grade.score > best ? `Sua melhor nota. Antes era ${best}` : `Sua melhor nota é ${best}`}</p>
      )}
    </>
  );
}

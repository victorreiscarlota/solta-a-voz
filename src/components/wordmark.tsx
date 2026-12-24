import { letterStyle } from "@/lib/voice";

const LETTERS = [..."Solte a Voz"];

/** O nome se solta letra por letra, na mesma regra da letra no palco: de voz fraca a voz cheia. */
export default function Wordmark() {
  return (
    <h1 aria-label="Solte a Voz" className="flex items-center gap-3 text-[34px] leading-10">
      {/* Barras de voz em forma de V; o mesmo desenho do ícone (src/app/icon.svg) */}
      <svg viewBox="4.9 4.9 22.2 22.2" className="size-8 shrink-0 text-accent" aria-hidden>
        <path d="M6.6 9v6.6M11.3 13.6v8M16 18.6v6.8M20.7 12v9.6M25.4 6.6v9" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
      </svg>
      <span aria-hidden>
        {LETTERS.map((letter, i) => (
          <span key={i} className={i > 7 ? "text-accent" : ""} style={letterStyle((i / (LETTERS.length - 1)) ** 1.5)}>
            {letter}
          </span>
        ))}
      </span>
    </h1>
  );
}

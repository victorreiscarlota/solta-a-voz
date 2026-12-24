import type { Line } from "./types";

/** Medidas de volume por segundo: uma a cada 20 ms. */
const RATE = 50;

const rms = (levels: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += levels[i] * levels[i];
  return Math.sqrt(sum / Math.max(to - from, 1));
};

/** Volume da voz isolada ao longo da música. */
export function voiceLevels(vocals: AudioBuffer): Float32Array {
  const data = vocals.getChannelData(0);
  const size = vocals.sampleRate / RATE;
  return Float32Array.from({ length: Math.floor(data.length / size) }, (_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.floor(i * size); j < (i + 1) * size; j += 8, count++) sum += data[j] * data[j];
    return Math.sqrt(sum / count);
  });
}

/** Desenho da voz em `bars` barras, de 0 a 1: os vazios são os trechos sem canto. */
export function voiceShape(levels: Float32Array, bars: number): number[] {
  const size = levels.length / bars;
  const shape = Array.from({ length: bars }, (_, i) => rms(levels, Math.floor(i * size), Math.floor((i + 1) * size)));
  const top = Math.max(...shape, 0.001);
  return shape.map((v) => v / top);
}

/** Uma barra por ponto do desenho da voz, num quadro de 24 de altura. `only` escolhe quais aparecem. */
export const barsPath = (shape: number[], only?: boolean[]) =>
  shape
    .map((level, i) => (only && !only[i] ? "" : `M${i + 0.5} ${12 - Math.max(0.75, level * 12)}V${12 + Math.max(0.75, level * 12)}`))
    .join("");

/**
 * Força com que cada palavra é cantada, de 0 a 1, comparada com o resto da mesma música. Os 10% mais
 * fracos valem 0 e os 5% mais fortes valem 1, para um grito isolado não achatar todo o resto.
 */
export function wordForce(lines: Line[], levels: Float32Array): number[][] {
  const raw = lines.map((line) =>
    line.words.map((w) => {
      const from = Math.min(Math.floor(w.start * RATE), levels.length - 1);
      return rms(levels, from, Math.min(Math.max(from + 1, Math.floor(w.end * RATE)), levels.length));
    }),
  );
  const sorted = raw.flat().sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const high = sorted[Math.floor(sorted.length * 0.95)] ?? 1;
  return raw.map((line) => line.map((v) => Math.min(Math.max((v - low) / (high - low || 1), 0), 1)));
}

/** A regra visual do app: voz fraca, letra fina e estreita; voz solta, letra pesada e larga. */
export const letterStyle = (force: number) => ({
  fontWeight: Math.round(400 + 300 * force),
  fontStretch: `${Math.round(75 + 25 * force)}%`,
});

import type { Line } from "./types";

/** Medidas por segundo. */
const RATE = 25;
/** Erro que ainda conta como afinado e erro que já não vale nada, em semitons. */
const IN_TUNE = 0.5;
const OFF = 2;
/** Quem canta sempre soa um pouco depois: reação, microfone, fone Bluetooth. Em medidas de 40 ms. */
const DELAYS = Array.from({ length: 13 }, (_, i) => i - 2);
/** Cantar qualquer nota acerta parte por sorte, e ninguém é idêntico à gravação: daqui a daqui vira 0 a 100. */
const LUCK = 0.3;
const GREAT = 0.97;

/** Quantas medidas com nota esperar antes de avisar que o microfone não está ouvindo nada. */
const PATIENCE = 5 * RATE;

export interface Grade {
  /** 0 a 100 */
  score: number;
  /** Por linha e palavra: acertou, errou, ou null enquanto ela não passou */
  words: (boolean | null)[][];
  /** Palavras no tom e palavras em que deu para medir o tom */
  right: number;
  measured: number;
  /** Acerto de cada medida, de 0 a 1; NaN onde não havia o que cantar */
  hits: Float32Array;
  /** Cantou pelo menos metade da música */
  enough: boolean;
  /** Nos últimos segundos de canto não chegou voz nenhuma */
  deaf: boolean;
}

/** Distância até a nota certa em qualquer oitava: cada um canta na altura da própria voz. */
function credit(sung: number, melody: number) {
  if (!(sung > 0)) return 0;
  const gap = Math.abs(((((sung - melody + 6) % 12) + 12) % 12) - 6);
  return Math.min(Math.max((OFF - gap) / (OFF - IN_TUNE), 0), 1);
}

const average = (values: Float32Array, from: number, to: number) => {
  let sum = 0;
  let count = 0;
  for (let i = Math.max(from, 0); i < Math.min(to, values.length); i++) {
    if (Number.isNaN(values[i])) continue;
    sum += values[i];
    count++;
  }
  return count ? sum / count : null;
};

/** Compara, instante a instante, o que a pessoa canta com a voz da gravação. */
export class Judge {
  /** NaN: ainda não passou. 0: ninguém cantando. */
  private melody: Float32Array;
  private sung: Float32Array;
  private last = -1;

  constructor(duration: number) {
    this.melody = new Float32Array(Math.ceil(duration * RATE) + 1).fill(NaN);
    this.sung = this.melody.slice();
  }

  /** Se já é hora de medir de novo. */
  wants(time: number) {
    return Math.floor(time * RATE) !== this.last;
  }

  hear(time: number, melody: number, sung: number) {
    const now = Math.min(Math.floor(time * RATE), this.melody.length - 1);
    // Se o navegador atrasou um pouco, a medida vale para o que ficou para trás.
    const from = now > this.last && now - this.last <= 5 ? this.last + 1 : now;
    this.melody.fill(melody, from, now + 1);
    this.sung.fill(sung, from, now + 1);
    this.last = now;
  }

  /** `lines` limita a conta aos versos: assobio e vocal de fundo ficam de fora. */
  grade(lines?: Line[]): Grade {
    const { melody, sung } = this;
    const spans = lines?.length ? lines.map((l) => [Math.floor(l.start * RATE), Math.ceil(l.end * RATE)]) : [[0, melody.length]];
    const notes: number[] = [];
    let passed = 0;
    let total = 0;
    let next = 0;
    for (const [start, end] of spans) {
      for (let i = Math.max(start, next); i < Math.min(end, melody.length); i++) {
        total++;
        if (Number.isNaN(melody[i])) continue;
        passed++;
        if (melody[i] > 0) notes.push(i);
      }
      next = Math.max(next, end);
    }

    // O atraso certo é o que mais combina com tudo o que já foi cantado.
    let best = { sum: -1, count: 0, delay: 0 };
    const at = (i: number, delay: number) =>
      Math.max(credit(sung[i + delay - 1], melody[i]), credit(sung[i + delay], melody[i]), credit(sung[i + delay + 1], melody[i]));
    for (const delay of DELAYS) {
      let sum = 0;
      let count = 0;
      for (const i of notes) {
        if (Number.isNaN(sung[i + delay] ?? NaN)) continue;
        sum += at(i, delay);
        count++;
      }
      if (sum > best.sum) best = { sum, count, delay };
    }

    const hits = new Float32Array(melody.length).fill(NaN);
    for (const i of notes) if (!Number.isNaN(sung[i + best.delay] ?? NaN)) hits[i] = at(i, best.delay);
    const share = best.count ? best.sum / best.count : 0;
    const recent = notes.slice(-PATIENCE);

    let right = 0;
    let measured = 0;
    const words = (lines ?? []).map((l) =>
      l.words.map((w) => {
        const [from, to] = [Math.floor(w.start * RATE), Math.ceil(w.end * RATE)];
        if (Number.isNaN(sung[to + best.delay] ?? NaN)) return null;
        const hit = average(hits, from, to);
        // Sem nota na gravação (fala, coro em várias vozes) não há tom para cobrar: basta ter cantado.
        if (hit === null) return sung.subarray(Math.max(from + best.delay, 0), to + best.delay + 1).some((note) => note > 0);
        measured++;
        if (hit >= 0.5) right++;
        return hit >= 0.5;
      }),
    );

    return {
      score: Math.round(100 * Math.min(Math.max((share - LUCK) / (GREAT - LUCK), 0), 1)),
      words,
      right,
      measured,
      hits,
      enough: total > 0 && passed >= total / 2,
      deaf: recent.length === PATIENCE && recent.filter((i) => sung[i] > 0).length < recent.length * 0.05,
    };
  }
}

/** Quais das `bars` barras do desenho da voz foram cantadas no tom. */
export function barHits(hits: Float32Array, bars: number): boolean[] {
  const size = hits.length / bars;
  return Array.from({ length: bars }, (_, i) => (average(hits, Math.floor(i * size), Math.floor((i + 1) * size)) ?? 0) >= 0.5);
}

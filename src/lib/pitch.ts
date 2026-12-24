/** Duração do trecho usado para medir um tom: dois ciclos da nota mais grave. */
export const PITCH_WINDOW = 0.043;
const LOWEST = 70;
const HIGHEST = 1000;
/** Abaixo disto é silêncio ou chiado do microfone. */
const QUIET = 0.003;
/**
 * O quanto a onda pode mudar de um ciclo para o outro e ainda ser uma nota. Ruído passa disso. Mais
 * apertado, duplas cantando em duas vozes ficam sem medida; mais solto, aparecem notas que não existem.
 */
const UNSTABLE = 0.25;

/** Som em um canal só e com o mínimo de amostras em que a voz ainda cabe. Mais leve de guardar e de medir. */
export function lighten(samples: Float32Array, sampleRate: number) {
  const step = Math.max(1, Math.floor(sampleRate / 11_000));
  const light = new Float32Array(Math.floor(samples.length / step));
  for (let i = 0; i < light.length; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += samples[i * step + j];
    light[i] = sum / step;
  }
  return { samples: light, sampleRate: sampleRate / step };
}

/**
 * Tom da voz no trecho, em semitons (69 é o lá de 440 Hz; quebrado quando está entre duas notas).
 * Devolve 0 quando não há nota: silêncio, respiração, consoante. É o método YIN: a nota é o menor
 * atraso em que a onda fica igual a ela mesma.
 */
export function detectPitch(samples: Float32Array, sampleRate: number): number {
  const { samples: wave, sampleRate: rate } = lighten(samples, sampleRate);
  let energy = 0;
  for (const value of wave) energy += value * value;
  const longest = Math.floor(rate / LOWEST);
  const size = wave.length - longest - 1;
  if (size < longest || Math.sqrt(energy / wave.length) < QUIET) return 0;

  const change = new Float32Array(longest + 2);
  change[0] = 1;
  let total = 0;
  for (let lag = 1; lag < change.length; lag++) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += (wave[i] - wave[i + lag]) ** 2;
    total += sum;
    change[lag] = total ? (sum * lag) / total : 1;
  }
  for (let lag = Math.floor(rate / HIGHEST); lag <= longest; lag++) {
    if (change[lag] > UNSTABLE) continue;
    while (lag < longest && change[lag + 1] < change[lag]) lag++;
    // O ciclo quase nunca cai numa amostra exata: a parábola pelos vizinhos acha o meio.
    const [a, b, c] = [change[lag - 1], change[lag], change[lag + 1]];
    const shift = a + c - 2 * b ? (a - c) / (2 * (a + c - 2 * b)) : 0;
    return 69 + 12 * Math.log2(rate / (lag + shift) / 440);
  }
  return 0;
}

import { lighten } from "./pitch";

const STEMS = ["instrumental", "vocals"] as const;
type Stem = (typeof STEMS)[number];
type Buffers = Record<Stem, AudioBuffer>;
/** Volume de cada faixa, de 0 a 1 */
export type Volumes = Record<Stem, number>;

/** O ouvido percebe volume em curva: assim a metade do controle soa como metade. */
const loudness = (volume: number) => volume ** 2;

/** Fones Bluetooth podem levar vários segundos para acordar. */
const SOUND_TIMEOUT = 10_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Toca instrumental e voz juntos. As duas faixas ficam decodificadas na memória e começam no mesmo
 * instante do relógio de áudio, então nunca saem de sincronia uma da outra.
 */
export class Player {
  onChange: () => void = () => {};
  onEnd: () => void = () => {};
  playing = false;
  duration = 0;

  /** Só existe depois do primeiro play: aberto fora de um clique, o navegador pode deixá-lo mudo. */
  private ctx?: AudioContext;
  /** O relógio de áudio já andou, então a saída de som está mesmo funcionando */
  private audible = false;
  private starting = false;
  private gains?: Record<Stem, GainNode>;
  private buffers?: Buffers;
  /** Versão leve da voz, para medir o tom: ler o buffer que está tocando faz o Firefox copiá-lo inteiro. */
  private voice?: ReturnType<typeof lighten>;
  private sources: AudioBufferSourceNode[] = [];
  /** Posição na música quando parado, ou no instante `startedAt` quando tocando */
  private position = 0;
  private startedAt = 0;
  private volumes: Volumes = { instrumental: 1, vocals: 0 };
  private request = 0;
  private abort?: AbortController;

  constructor(private songId: string) {}

  /** Baixa as faixas no tom pedido e troca sem perder o ponto da música. */
  async load(key: number): Promise<AudioBuffer | null> {
    const ticket = ++this.request;
    this.abort?.abort();
    const { signal } = (this.abort = new AbortController());
    const decoder = new OfflineAudioContext(2, 1, 44_100);
    const fetchStem = async (stem: Stem) => {
      // Sem cache: uma carga cancelada no meio estragaria a próxima, e o servidor é local.
      const url = `/api/songs/${this.songId}/audio/${stem}?key=${key}`;
      const response = await fetch(url, { signal, cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).error);
      return decoder.decodeAudioData(await response.arrayBuffer());
    };
    let stems: AudioBuffer[];
    try {
      stems = await Promise.all([fetchStem("instrumental"), fetchStem("vocals")]);
    } catch (error) {
      if (ticket !== this.request) return null;
      throw error instanceof TypeError ? new Error("Não consegui carregar o áudio.") : error;
    }
    if (ticket !== this.request) return null; // já pediram outro tom
    const [instrumental, vocals] = stems;

    const wasPlaying = this.playing;
    const at = this.time;
    this.stopSources();
    this.buffers = { instrumental, vocals };
    this.voice = lighten(vocals.getChannelData(0), vocals.sampleRate);
    this.duration = instrumental.duration;
    this.position = at;
    if (wasPlaying) this.start();
    this.onChange();
    return vocals;
  }

  /** Posição que está saindo da caixa de som agora (desconta o atraso do Bluetooth, por exemplo). */
  get time() {
    if (!this.playing || !this.ctx) return this.position;
    const elapsed = this.ctx.currentTime - this.startedAt - (this.ctx.outputLatency || 0);
    return Math.min(this.position + Math.max(0, elapsed), this.duration);
  }

  /** A voz da gravação nos `seconds` segundos antes de `time`, já no tom que está tocando. */
  voiceAt(time: number, seconds: number) {
    const { samples, sampleRate } = this.voice!;
    const end = Math.round(time * sampleRate);
    return { samples: samples.subarray(Math.max(0, end - Math.round(seconds * sampleRate)), end), sampleRate };
  }

  /** Chame de dentro de um clique ou tecla. Falha com uma mensagem para a pessoa se o som não ligar. */
  async play() {
    if (this.playing || this.starting || !this.buffers) return;
    this.starting = true;
    try {
      await this.turnOnSound();
    } finally {
      this.starting = false;
    }
    if (!this.ctx) return; // a página foi fechada durante a espera
    if (this.position >= this.duration - 0.1) this.position = 0;
    this.start();
    this.onChange();
  }

  pause() {
    if (!this.playing) return;
    this.position = this.time;
    this.stopSources();
    this.onChange();
  }

  seek(to: number) {
    const wasPlaying = this.playing;
    this.stopSources();
    this.position = Math.min(Math.max(0, to), this.duration);
    if (wasPlaying) this.start();
    this.onChange();
  }

  setVolumes(volumes: Volumes) {
    this.volumes = volumes;
    const { ctx, gains } = this;
    if (!ctx || !gains) return;
    for (const stem of STEMS) gains[stem].gain.setTargetAtTime(loudness(volumes[stem]), ctx.currentTime, 0.02);
  }

  dispose() {
    this.request++;
    this.abort?.abort();
    this.stopSources();
    this.closeSound();
    this.buffers = this.voice = undefined;
  }

  /**
   * Espera o relógio de áudio andar de verdade. Sem saída de som pronta, o Firefox nunca termina o
   * resume() e o Chrome diz "running" com o relógio parado; nos dois casos nada tocaria, sem erro.
   */
  private async turnOnSound() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext({ latencyHint: "playback" }));
      this.gains = { instrumental: ctx.createGain(), vocals: ctx.createGain() };
      for (const stem of STEMS) {
        this.gains[stem].gain.value = loudness(this.volumes[stem]);
        this.gains[stem].connect(ctx.destination);
      }
    }
    const ctx = this.ctx;
    if (ctx.state !== "running") this.audible = false;
    ctx.resume().catch(() => {}); // rejeita quando a página fecha durante a espera
    const limit = performance.now() + SOUND_TIMEOUT;
    const from = ctx.currentTime;
    while (!this.audible) {
      await wait(30);
      if (this.ctx !== ctx) return;
      this.audible = ctx.state === "running" && ctx.currentTime > from + 0.1;
      if (!this.audible && performance.now() > limit) {
        this.closeSound(); // a próxima tentativa abre a saída de som que estiver valendo na hora
        throw new Error("O som não saiu. Se o fone já está conectado, desconecte e conecte de novo no Bluetooth, ou troque a saída de som do computador.");
      }
    }
  }

  private closeSound() {
    this.ctx?.close().catch(() => {});
    this.ctx = this.gains = undefined;
    this.audible = false;
  }

  private start() {
    const { ctx, buffers, gains } = this;
    if (!ctx || !buffers || !gains) return;
    this.startedAt = ctx.currentTime + 0.05;
    this.sources = STEMS.map((stem) => {
      const source = new AudioBufferSourceNode(ctx, { buffer: buffers[stem] });
      source.connect(gains[stem]);
      source.start(this.startedAt, this.position);
      return source;
    });
    this.sources[0].onended = () => {
      this.stopSources();
      this.position = this.duration;
      this.onEnd();
      this.onChange();
    };
    this.playing = true;
  }

  private stopSources() {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
    this.playing = false;
  }
}

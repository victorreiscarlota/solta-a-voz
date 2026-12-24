import { detectPitch, PITCH_WINDOW } from "./pitch";

const PROBLEMS: Record<string, string> = {
  NotAllowedError: "O navegador bloqueou o microfone. Libere no ícone ao lado do endereço e tente de novo.",
  NotFoundError: "Não achei nenhum microfone neste computador.",
  NotReadableError: "Outro programa está usando o microfone. Feche-o e tente de novo.",
};

/** Ouve quem está cantando. O som é medido na hora e descartado: nada é gravado nem enviado. */
export class Microphone {
  private samples: Float32Array<ArrayBuffer>;

  private constructor(
    private stream: MediaStream,
    private ctx: AudioContext,
    private analyser: AnalyserNode,
  ) {
    this.samples = new Float32Array(analyser.fftSize);
  }

  /** Pede a permissão, se ainda não tiver. Sem `deviceId`, usa o microfone padrão do computador. */
  static async open(deviceId: string): Promise<Microphone> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { ideal: deviceId } : undefined,
          // Tira da conta o que sai da caixa de som; senão a voz guia ganharia a nota.
          echoCancellation: true,
          autoGainControl: true,
          // Feito para conversa, trata nota longa como ruído e a apaga.
          noiseSuppression: false,
        },
      });
    } catch (error) {
      throw new Error(PROBLEMS[(error as Error).name] ?? "Não consegui abrir o microfone.");
    }
    const ctx = new AudioContext();
    const analyser = new AnalyserNode(ctx, { fftSize: 4096 });
    ctx.createMediaStreamSource(stream).connect(analyser);
    void ctx.resume().catch(() => {});
    return new Microphone(stream, ctx, analyser);
  }

  /** Nota cantada agora, em semitons; 0 se não há voz. */
  note(): number {
    this.analyser.getFloatTimeDomainData(this.samples);
    const { sampleRate } = this.ctx;
    return detectPitch(this.samples.subarray(-Math.round(PITCH_WINDOW * sampleRate)), sampleRate);
  }

  close() {
    this.stream.getTracks().forEach((track) => track.stop());
    void this.ctx.close().catch(() => {});
  }
}

/** Microfones ligados. Os nomes só aparecem depois da permissão. */
export async function listMicrophones(): Promise<{ id: string; name: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === "audioinput" && d.label && !["default", "communications"].includes(d.deviceId))
    .map((d) => ({ id: d.deviceId, name: d.label }));
}

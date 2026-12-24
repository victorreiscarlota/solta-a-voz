import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Judge, type Grade } from "./judge";
import { listMicrophones, Microphone } from "./microphone";
import { detectPitch, PITCH_WINDOW } from "./pitch";
import type { Player } from "./player";
import { recall, remember } from "./storage";
import type { Line } from "./types";

/** Medidas entre uma atualização da tela e outra */
const REFRESH = 6;

/** Ouve o microfone enquanto a música toca e dá a nota de quem canta. */
export function useGrade(player: RefObject<Player | null>, playing: boolean, lines: Line[] | undefined) {
  const mic = useRef<Microphone | null>(null);
  const onStage = useRef(true);
  const judge = useRef<Judge | null>(null);
  const [listening, setListening] = useState(false);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [microphones, setMicrophones] = useState<{ id: string; name: string }[]>([]);
  const [microphone, setMicrophone] = useState(() => recall("microphone", ""));

  const reset = useCallback(() => {
    judge.current = null;
    setGrade(null);
  }, []);

  const stop = useCallback(() => {
    mic.current?.close();
    mic.current = null;
    setListening(false);
    reset();
  }, [reset]);

  /** Falha com uma mensagem para a pessoa se o microfone não abrir. */
  const listen = useCallback(async (id: string) => {
    const opened = await Microphone.open(id);
    if (!onStage.current) return opened.close(); // saiu da música com o pedido de permissão aberto
    mic.current?.close();
    mic.current = opened;
    setListening(true);
    const available = await listMicrophones();
    // Se o escolhido foi desligado, o navegador abriu o padrão no lugar dele.
    const used = available.some((m) => m.id === id) ? id : "";
    setMicrophones(available);
    setMicrophone(used);
    remember("microphone", used);
  }, []);

  useEffect(() => {
    onStage.current = true;
    return () => {
      onStage.current = false;
      mic.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!listening || !playing || !player.current) return;
    const p = player.current;
    const current = (judge.current ??= new Judge(p.duration));
    let count = 0;
    const timer = setInterval(() => {
      const { time } = p;
      if (!mic.current || !current.wants(time)) return;
      const original = p.voiceAt(time, PITCH_WINDOW);
      current.hear(time, detectPitch(original.samples, original.sampleRate), mic.current.note());
      if (++count % REFRESH === 0) setGrade(current.grade(lines));
    }, 15);
    return () => {
      clearInterval(timer);
      if (judge.current === current) setGrade(current.grade(lines));
    };
  }, [listening, playing, lines, player]);

  return { listening, grade, microphones, microphone, listen, stop, reset };
}

export type Step = "queued" | "resolve" | "separate" | "align" | "ready" | "error";

export type Source =
  | { kind: "link"; url: string }
  | { kind: "file"; file: string; name: string };

export interface Song {
  id: string;
  title: string;
  artist: string;
  source: Source;
  step: Step;
  /** 0 a 1, dentro da etapa atual */
  progress: number;
  error?: string;
  createdAt: number;
  duration?: number;
  hasCover: boolean;
  /** De onde o áudio veio de fato (o Spotify, por exemplo, só diz qual é a música) */
  audioUrl?: string;
  /** Nome do áudio original dentro da pasta da música */
  file?: string;
  embeddedLyrics?: string;
  instrumental?: boolean;
  /** Ajuste da letra em segundos; positivo atrasa */
  offset: number;
}

export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface Line {
  text: string;
  start: number;
  end: number;
  words: Word[];
}

export interface Candidate {
  source: string;
  url?: string;
  title?: string;
  artist?: string;
  text: string;
}

export interface AlignedCandidate extends Candidate {
  /** O quanto a letra bate com a voz da gravação: de 0,3 a 0,5 é a certa, perto de 0 é outra música */
  score: number;
  lines: Line[];
}

export interface Lyrics {
  chosen: number;
  candidates: AlignedCandidate[];
}

export interface SearchResult {
  url: string;
  title: string;
  channel: string;
  duration: number;
  cover: string;
}

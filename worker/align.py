"""Descobre em que instante cada palavra da letra é cantada.

A voz isolada passa por um reconhecedor de fala (MMS) que dá, a cada 20 ms, a chance de cada
fonema. O alinhamento forçado encaixa a letra nesse mapa. O encaixe também serve de prova: letra
errada encaixa mal, então dá para comparar as letras achadas em cada site e ficar com a certa.
"""

import re
from pathlib import Path

import numpy as np
import torch
import torchaudio
from rapidfuzz.distance import LCSseq
from unidecode import unidecode

from separate import decode

RATE = 16000
# Abaixo disto a letra é de outra música: as certas ficam entre 0,3 e 0,5 e as trocadas, perto de 0,07.
WRONG = 0.15
STEP = 320  # amostras por quadro do modelo (20 ms)
FRAME = STEP / RATE
# Silêncio mais longo que isto (segundos) é trecho instrumental; mais curto, é respiração.
PAUSE = 2.5
# Quanto custa, por quadro de trecho instrumental, ter ali uma letra sendo cantada, o meio de uma
# palavra ou o meio de uma linha. Entre uma linha e outra é de graça.
SUNG, IN_WORD, IN_LINE = 5.0, 1.0, 0.2

bundle = torchaudio.pipelines.MMS_FA
TOKENS = bundle.get_dict(star=None)

SECTION = re.compile(r"^\s*[\[\(](verso|verse|refr[aã]o|chorus|ponte|bridge|intro|outro|pr[eé]|pre|p[oó]s|post|"
                     r"hook|letra|instrumental|interl[uú]dio|interlude|solo|part|coro|final|break|drop)[^\]\)]*[\]\)]\s*$", re.I)
BRACKETS = re.compile(r"^\s*\[[^\]]*\]\s*$")
LRC = re.compile(r"\[(\d+):(\d+(?:[.:]\d+)?)\]")
WORD_LRC = re.compile(r"<\d+:\d+(?:\.\d+)?>")


def load_voice(path: Path) -> np.ndarray:
    return decode(path, RATE, 1)[0]


def is_silent(voice: np.ndarray) -> bool:
    """Música instrumental: quase nada sobra na faixa de voz."""
    n = len(voice) // RATE
    if n == 0:
        return True
    rms = np.sqrt((voice[: n * RATE].reshape(n, RATE) ** 2).mean(1))
    return (rms > 0.015).sum() < 5


def pauses(voice: np.ndarray) -> np.ndarray:
    """Diz, para cada quadro, se ele está num trecho instrumental."""
    n = len(voice) // STEP
    power = (voice[: n * STEP].reshape(n, STEP) ** 2).mean(1)
    level = 10 * np.log10(np.convolve(power, np.ones(15) / 15, "same") + 1e-12)
    # Relativo à parte mais forte da voz: o que vaza dos instrumentos fica bem abaixo dela.
    quiet = level < np.percentile(level, 98) - 35
    edges = np.flatnonzero(np.diff(quiet, prepend=False, append=False))
    for start, end in zip(edges[::2], edges[1::2]):
        if (end - start) * FRAME < PAUSE:
            quiet[start:end] = False
    return quiet


def emissions(voice: np.ndarray, on_progress) -> torch.Tensor:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = bundle.get_model(with_star=False).to(device).eval()
    chunk, pad = 24 * RATE, 2 * RATE
    total = len(voice) // STEP
    out = []
    with torch.inference_mode():
        for start in range(0, len(voice), chunk):
            left = min(pad, start)
            piece = voice[start - left : start + chunk + pad]
            want = min(chunk, len(voice) - start) // STEP
            piece = np.pad(piece, (0, max(0, RATE - len(piece)) + STEP))
            wave = torch.from_numpy(piece).to(device)[None]
            logits = torch.log_softmax(model(wave)[0][0].float(), -1).cpu()
            out.append(logits[left // STEP : left // STEP + want])
            on_progress(min((start + chunk) / len(voice), 1))
    del model
    if device == "cuda":
        torch.cuda.empty_cache()
    return torch.cat(out)[:total]


def parse_lyrics(text: str) -> list[dict]:
    """Texto puro ou LRC -> linhas {text, time}. Tira marcações como [Refrão]."""
    lines = []
    for raw in text.replace("\r", "").split("\n"):
        times = LRC.findall(raw)
        body = WORD_LRC.sub("", LRC.sub("", raw))
        body = re.sub(r"\s+", " ", body).strip()
        if re.match(r"^\[[a-z]+:.*\]$", body, re.I) or SECTION.match(body) or BRACKETS.match(body):
            continue
        if not any(c.isalnum() for c in body):
            continue
        for minute, second in times or [(None, None)]:
            time = int(minute) * 60 + float(second.replace(":", ".")) if minute is not None else None
            lines.append({"text": body, "time": time})
    if lines and all(l["time"] is not None for l in lines):
        lines.sort(key=lambda l: l["time"])
    return lines


def tokenize(word: str) -> list[int]:
    plain = re.sub(r"[^a-z']", "", unidecode(word).lower()).strip("'")
    return [TOKENS[c] for c in plain if c in TOKENS]


def coverage(emission: torch.Tensor, lines: list[dict]) -> float:
    """Quanto do que se ouve está na letra. Cai quando faltam estrofes ou repetições."""
    heard = [t for t in torch.unique_consecutive(emission.argmax(-1)).tolist() if t != 0]
    written = [t for line in lines for word in line["text"].split(" ") for t in tokenize(word)]
    return LCSseq.similarity(heard, written) / max(len(heard), 1)


def best_path(emission: np.ndarray, tokens: np.ndarray, cost: np.ndarray, quiet: np.ndarray) -> np.ndarray | None:
    """Alinhamento forçado (Viterbi sobre CTC). Devolve o estado de cada quadro.

    Os estados alternam pausa e letra: 2k é a pausa antes da letra k, e 2k + 1 é a própria letra.
    `cost` é o preço de cada estado nos quadros `quiet`. O forced_align do torchaudio não tem isso e
    adianta o começo de uma linha para a nota sustentada da anterior, antes do trecho instrumental.
    """
    labels = np.zeros(2 * len(tokens) + 1, dtype=np.int64)
    labels[1::2] = tokens
    # A pausa entre duas letras é opcional, menos quando são iguais: sem ela, virariam uma só.
    jump = np.zeros(len(labels), dtype=bool)
    jump[3::2] = tokens[1:] != tokens[:-1]

    total = np.full(len(labels), -np.inf, dtype=np.float32)
    total[:2] = emission[0, labels[:2]]
    back = np.zeros((len(emission), len(labels)), dtype=np.uint8)
    one, two = np.full_like(total, -np.inf), np.full_like(total, -np.inf)
    for t in range(1, len(emission)):
        one[1:] = total[:-1]
        two[2:] = np.where(jump[2:], total[:-2], -np.inf)
        back[t][one > total] = 1
        total = np.maximum(total, one)
        back[t][two > total] = 2
        total = np.maximum(total, two) + emission[t, labels]
        if quiet[t]:
            total -= cost
    state = len(labels) - 1 if total[-1] > total[-2] else len(labels) - 2
    if total[state] == -np.inf:
        return None
    states = np.empty(len(emission), dtype=np.int64)
    for t in range(len(emission) - 1, -1, -1):
        states[t] = state
        state -= int(back[t, state])
    return states


def align(emission: torch.Tensor, lines: list[dict], quiet: np.ndarray) -> tuple[list[dict], float]:
    """Devolve as linhas com o tempo de cada palavra e a nota do encaixe (0 a 1)."""
    words = []  # (linha, texto, tokens)
    for i, line in enumerate(lines):
        for text in line["text"].split(" "):
            words.append((i, text, tokenize(text)))
    tokens = [t for w in words for t in w[2]]
    if not tokens or len(tokens) * 1.2 > len(emission):
        return [], 0.0

    # Preço de cada pausa: depende de ela ficar dentro de uma palavra, de uma linha ou entre linhas.
    owner = [(i, w) for w, (i, _, toks) in enumerate(words) for _ in toks]
    cost = np.full(2 * len(tokens) + 1, SUNG, dtype=np.float32)
    cost[[0, -1]] = 0
    cost[2:-1:2] = [IN_WORD if a == b else IN_LINE if a[0] == b[0] else 0 for a, b in zip(owner, owner[1:])]

    scores = emission.numpy()
    states = best_path(scores, np.array(tokens), cost, quiet)
    if states is None:
        return [], 0.0
    labels = np.where(states % 2, np.array(tokens)[np.minimum(states // 2, len(tokens) - 1)], 0)
    # 1 quer dizer que a letra é exatamente o que o modelo ouviu.
    score = float(np.exp((scores[np.arange(len(scores)), labels] - scores.max(-1)).mean() * 4))

    frames = np.arange(len(tokens)) * 2 + 1
    spans = list(zip(np.searchsorted(states, frames), np.searchsorted(states, frames, side="right")))

    out = [{"text": l["text"], "words": []} for l in lines]
    k = 0
    for i, text, toks in words:
        if toks:
            start, end = float(spans[k][0] * FRAME), float(spans[k + len(toks) - 1][1] * FRAME)
            k += len(toks)
        else:  # "&", números e afins: gruda no fim da palavra anterior
            before = out[i]["words"][-1]["end"] if out[i]["words"] else None
            start = end = before
        out[i]["words"].append({"text": text, "start": start, "end": end})
    return finish(out, len(emission) * FRAME), score


def finish(lines: list[dict], duration: float) -> list[dict]:
    lines = [l for l in lines if any(w["start"] is not None for w in l["words"])]
    for line in lines:
        words = line["words"]
        for w in reversed(range(len(words))):
            if words[w]["start"] is None:
                words[w]["start"] = words[w]["end"] = words[w + 1]["start"]
        # O CTC marca só o ataque de cada sílaba; a palavra soa até perto da próxima.
        for a, b in zip(words, words[1:]):
            a["end"] = max(a["end"], min(b["start"], a["end"] + 0.6))
    for line, after in zip(lines, lines[1:] + [None]):
        limit = after["words"][0]["start"] if after else duration
        last = line["words"][-1]
        last["end"] = max(last["end"], min(limit, last["end"] + 0.35))
        for w in line["words"]:
            w["start"], w["end"] = round(w["start"], 3), round(w["end"], 3)
        line["start"], line["end"] = line["words"][0]["start"], last["end"]
    return lines


def with_line_times(aligned: list[dict], lines: list[dict], emission: torch.Tensor, quiet: np.ndarray) -> list[dict]:
    """Letra que já veio com tempo por linha: refaz só as linhas que fugiram dele.

    O tempo do site é de outra gravação, que pode começar antes ou depois; por isso primeiro se
    mede o deslocamento entre as duas.
    """
    if len(aligned) != len(lines) or any(l["time"] is None for l in lines):
        return aligned
    shift = float(np.median([a["start"] - l["time"] for a, l in zip(aligned, lines)]))
    off = [abs(a["start"] - l["time"] - shift) for a, l in zip(aligned, lines)]
    if np.median(off) > 0.8:  # é outra versão da música: o tempo do site não ajuda
        return aligned
    for i, line in enumerate(lines):
        if off[i] < 1.5:
            continue
        begin = max(0, line["time"] + shift - 0.4)
        end = lines[i + 1]["time"] + shift + 0.2 if i + 1 < len(lines) else begin + 8
        window = slice(int(begin / FRAME), int(end / FRAME))
        fixed, _ = align(emission[window], [line], quiet[window]) if len(emission[window]) else ([], 0)
        if fixed:
            for w in fixed[0]["words"]:
                w["start"], w["end"] = round(w["start"] + begin, 3), round(w["end"] + begin, 3)
            fixed[0]["start"], fixed[0]["end"] = fixed[0]["words"][0]["start"], fixed[0]["words"][-1]["end"]
            aligned[i] = fixed[0]
    return aligned


def transcribe(voice: np.ndarray, on_progress) -> str:
    """Último recurso: ninguém tem a letra, então escreve o que se ouve."""
    from faster_whisper import WhisperModel

    cuda = torch.cuda.is_available()
    model = WhisperModel("large-v3-turbo" if cuda else "small", device="cuda" if cuda else "cpu",
                         compute_type="int8_float16" if cuda else "int8")
    segments, info = model.transcribe(voice, vad_filter=True, condition_on_previous_text=False,
                                      word_timestamps=True)
    lines = []
    for seg in segments:
        on_progress(min(seg.end / info.duration, 1))
        line = ""
        for word in seg.words or []:
            # Quebra em frases curtas o bastante para caber na tela.
            if line and (len(line) > 42 or (len(line) > 18 and line[-1] in ",.!?;")):
                lines.append(line)
                line = ""
            line += word.word if line else word.word.strip()
        if line:
            lines.append(line)
    return "\n".join(l.strip(" ,.") for l in lines)

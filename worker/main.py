"""Etapas pesadas do Solte a Voz, chamadas pelo Next.js.

    python main.py <etapa>      (entrada em JSON pelo stdin)

Cada linha do stdout é um JSON: {"progress": 0.4}, {"result": ...} ou {"error": "..."}.
"""

import json
import os
import sys
import time
import traceback
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

# As bibliotecas às vezes imprimem no stdout; o canal com o Next fica reservado.
channel = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stderr.reconfigure(encoding="utf-8")


def emit(**message) -> None:
    channel.write(json.dumps(message, ensure_ascii=False) + "\n")


def progress_reporter(start=0.0, end=1.0):
    last = [0.0]

    def report(value: float) -> None:
        if time.monotonic() - last[0] > 0.3:
            last[0] = time.monotonic()
            emit(progress=round(start + (end - start) * value, 3))

    return report


def step_search(job):
    from sources import search

    return search(job["query"])


def step_resolve(job):
    from sources import resolve

    return resolve(job["source"], Path(job["folder"]), progress_reporter())


def step_genius(job):
    from sources import genius

    return genius(job["title"], job["artist"])


def step_separate(job):
    from separate import separate

    folder = Path(job["folder"])
    separate(folder / job["file"], folder, progress_reporter())


def step_align(job):
    """Alinha todas as letras candidatas com a voz e dá uma nota para cada uma."""
    import align as a

    voice = a.load_voice(Path(job["folder"]) / "vocals.mp3")
    candidates = job["candidates"]
    if not candidates and a.is_silent(voice):
        return {"instrumental": True, "candidates": []}
    emission = a.emissions(voice, progress_reporter(0, 0.7))
    quiet = a.pauses(voice)[: len(emission)]

    def run(candidate):
        lines = a.parse_lyrics(candidate["text"])
        aligned, fit = a.align(emission, lines, quiet)
        # O encaixe sozinho prefere letra curta; a cobertura cobra o que ficou faltando.
        score = fit * a.coverage(emission, lines)
        aligned = a.with_line_times(aligned, lines, emission, quiet)
        return {**candidate, "score": round(score, 3), "lines": aligned}

    done = [run(c) for c in candidates]
    if job.get("transcribe") and all(c["score"] < a.WRONG for c in done):
        text = a.transcribe(voice, progress_reporter(0.7, 1))
        if text:
            done.append(run({"source": "Transcrição", "text": text}))
    return {"instrumental": False, "candidates": [c for c in done if c["lines"]]}


def step_models(job):
    """Baixa os modelos com antecedência, para a primeira música não ficar parada esperando."""
    import align
    from separate import load_vocal_model

    load_vocal_model()
    align.bundle.get_model(with_star=False)


STEPS = {
    "models": step_models,
    "search": step_search,
    "resolve": step_resolve,
    "genius": step_genius,
    "separate": step_separate,
    "align": step_align,
}

if __name__ == "__main__":
    try:
        job = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        emit(result=STEPS[sys.argv[1]](job))
    except Exception as e:
        traceback.print_exc()
        known = type(e).__name__ == "SourceError"
        emit(error=str(e) if known else f"O preparo falhou: {e}")
        sys.exit(1)

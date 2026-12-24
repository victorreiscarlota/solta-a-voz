"""Separa a voz do instrumental com o Demucs."""

import subprocess
from pathlib import Path

import numpy as np
import torch
from demucs.apply import apply_model
from demucs.hf import DEFAULT_NAMESPACE, hf_repo_name, load_safetensors_model
from huggingface_hub import hf_hub_download

RATE = 44100


def decode(path: Path, rate: int, channels: int) -> np.ndarray:
    """Qualquer formato que o ffmpeg leia -> float32 [canais, amostras]."""
    cmd = ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0",
           "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, channels).T.copy()


def encode(audio: torch.Tensor, path: Path) -> None:
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", "2", "-ar", str(RATE), "-i", "-",
           "-c:a", "libmp3lame", "-b:a", "320k", "-f", "mp3", f"{path}.part"]
    subprocess.run(cmd, input=audio.T.contiguous().numpy().tobytes(), check=True)
    Path(f"{path}.part").replace(path)  # só aparece com o nome final quando está completo


def load_vocal_model():
    """O htdemucs_ft é um conjunto de 4 modelos, um por fonte. Só o da voz interessa aqui."""
    repo = f"{DEFAULT_NAMESPACE}/{hf_repo_name('htdemucs_ft')}"
    return load_safetensors_model(hf_hub_download(repo, "04573f0d.safetensors")).eval()


def separate(source: Path, folder: Path, on_progress) -> None:
    """Grava vocals.mp3 e instrumental.mp3 em `folder`."""
    device = "cuda" if torch.cuda.is_available() else "cpu"
    mix = torch.from_numpy(decode(source, RATE, 2))
    model = load_vocal_model()

    ref = mix.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    # Duas passadas deslocadas melhoram um pouco a separação; na CPU, uma já demora.
    shifts = 2 if device == "cuda" else 1

    def callback(info):
        if info["state"] == "end":
            done = info["shift_idx"] + info["segment_offset"] / mix.shape[1]
            on_progress(done / shifts)

    with torch.inference_mode():
        out = apply_model(model, ((mix - mean) / std)[None], shifts=shifts, overlap=0.25,
                          device=device, callback=callback)[0]
    vocals = out[model.sources.index("vocals")].cpu() * std + mean
    # O que sobra da mistura original preserva mais detalhe do que somar as outras fontes.
    instrumental = mix - vocals

    peak = max(vocals.abs().max().item(), instrumental.abs().max().item(), 1.0)
    encode(vocals / peak, folder / "vocals.mp3")
    encode(instrumental / peak, folder / "instrumental.mp3")

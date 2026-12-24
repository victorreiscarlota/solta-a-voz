// Instala a parte em Python: Demucs, alinhamento da letra e yt-dlp. Rode com `pnpm run setup`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const windows = process.platform === "win32";
const worker = path.resolve(import.meta.dirname, "..", "worker");
const venv = path.join(worker, ".venv");
const bin = (name) => path.join(venv, windows ? "Scripts" : "bin", windows ? `${name}.exe` : name);

const works = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;

function run(cmd, args, input) {
  const stdio = [input ? "pipe" : "inherit", "inherit", "inherit"];
  if (spawnSync(cmd, args, { stdio, cwd: worker, input }).status !== 0) {
    console.error("\nA instalação parou no comando acima. Corrija o erro e rode de novo: ela continua de onde parou.");
    process.exit(1);
  }
}

if (!works("ffmpeg", ["-version"])) {
  console.error("Falta o ffmpeg. No Windows: winget install Gyan.FFmpeg. No Mac: brew install ffmpeg.");
  process.exit(1);
}

if (!existsSync(bin("python"))) {
  const supported = "import sys; sys.exit(not (3, 10) <= sys.version_info[:2] <= (3, 13))";
  const options = [["py", "-3.13"], ["py", "-3.12"], ["py", "-3.11"], ["py", "-3.10"], ["python3"], ["python"]];
  const python = options.find(([cmd, ...args]) => works(cmd, [...args, "-c", supported]));
  if (!python) {
    console.error("Instale o Python 3.10, 3.11, 3.12 ou 3.13 e rode de novo.");
    process.exit(1);
  }
  run(python[0], [...python.slice(1), "-m", "venv", venv]);
}

const nvidia = works("nvidia-smi", []);
console.log(nvidia ? "Placa NVIDIA encontrada: a separação vai rodar nela." : "Sem placa NVIDIA: a separação vai usar o processador.");
const torchIndex = process.platform === "darwin" ? [] : ["--index-url", `https://download.pytorch.org/whl/${nvidia ? "cu126" : "cpu"}`];

run(bin("python"), ["-m", "pip", "install", "-q", "--disable-pip-version-check", "uv"]);
run(bin("uv"), ["pip", "install", "--python", bin("python"), ...torchIndex, "-r", "requirements-torch.txt"]);
run(bin("uv"), ["pip", "install", "--python", bin("python"), "-r", "requirements.txt"]);
console.log("Baixando os modelos (cerca de 1,3 GB)…");
run(bin("python"), ["main.py", "models"], "{}");
console.log("\nPronto. Agora rode `pnpm dev` e abra http://localhost:3000.");

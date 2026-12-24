// Roda no build da Vercel: põe o ffmpeg do Linux em bin/, para o site trocar o tom das músicas.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync } from "node:fs";

mkdirSync("bin", { recursive: true });
copyFileSync("node_modules/@ffmpeg-installer/linux-x64/ffmpeg", "bin/ffmpeg");
chmodSync("bin/ffmpeg", 0o755);
// Falha aqui, e não na hora de cantar, se este ffmpeg não souber trocar o tom.
const test = ["-v", "error", "-f", "lavfi", "-i", "sine=d=2", "-af", "rubberband=pitch=1.12:formant=preserved", "-c:a", "libmp3lame", "-f", "null", "-"];
execFileSync("bin/ffmpeg", test, { stdio: "inherit" });
console.log("ffmpeg pronto: troca de tom funcionando");

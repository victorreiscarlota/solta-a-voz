import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { ROOT } from "./store";

const WORKER = path.join(ROOT, "worker");
const PYTHON =
  process.platform === "win32"
    ? path.join(WORKER, ".venv", "Scripts", "python.exe")
    : path.join(WORKER, ".venv", "bin", "python");

interface Options {
  onProgress?: (value: number) => void;
  signal?: AbortSignal;
}

/** Roda uma etapa do worker em Python (veja worker/main.py) e devolve o resultado dela. */
export function runWorker<T>(step: string, input: object, { onProgress, signal }: Options = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!existsSync(PYTHON)) {
      reject(new Error("A parte em Python não está instalada. Rode `npm run setup` e tente de novo."));
      return;
    }
    const child = spawn(PYTHON, [path.join(WORKER, "main.py"), step], {
      signal,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: "1" },
    });
    let result: { value: T } | undefined;
    let error: string | undefined;
    let log = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (log = (log + chunk).slice(-4000)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const message = JSON.parse(line);
      if ("progress" in message) onProgress?.(message.progress);
      if ("result" in message) result = { value: message.result };
      if ("error" in message) error = message.error;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (result) return resolve(result.value);
      console.error(`[worker ${step}] saiu com código ${code}\n${log}`);
      reject(new Error(error ?? "O preparo parou no meio. Tente de novo."));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

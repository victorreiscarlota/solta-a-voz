import { del, list, put } from "@vercel/blob";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { lightCopy, STEMS } from "./audio";
import { blobPath, CLOUD, LIBRARY, readLibrary } from "./cloud";
import { folder, listSongs } from "./store";
import { voiceDrawing } from "./voice-drawing";

const FILES = {
  "instrumental.mp3": "audio/mpeg",
  "vocals.mp3": "audio/mpeg",
  "cover.jpg": "image/jpeg",
  "voice.svg": "image/svg+xml",
  "lyrics.json": "application/json",
};

/** Só copia se este computador estiver ligado ao site (veja o README). */
const linked = () => !CLOUD && !!process.env.BLOB_READ_WRITE_TOKEN;

const shared = globalThis as unknown as { __publish?: { timer?: NodeJS.Timeout; tail: Promise<void> } };

/** Copia para o site o que mudou. Se a internet cair, a próxima mudança ou a próxima abertura do app completa. */
export function publishSoon() {
  if (!linked()) return;
  const state = (shared.__publish ??= { tail: Promise.resolve() });
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.tail = state.tail.then(publish).catch((error) => console.error("[site] não consegui copiar as músicas:", error));
  }, 2000);
}

async function publish() {
  const local = listSongs();
  // Sem nenhuma música aqui, é mais provável que a pasta tenha mudado de lugar do que a pessoa ter apagado tudo.
  if (!local.length) return;
  const before = await readLibrary();
  const ready = local.filter((s) => s.step === "ready");
  const files: Record<string, string> = {};

  for (const { id } of ready) {
    await voiceDrawing(id);
    for (const [name, contentType] of Object.entries(FILES)) {
      const file = path.join(folder(id), name);
      const info = await stat(file).catch(() => null);
      if (!info) continue;
      const pathname = blobPath(id, name);
      const stem = STEMS.find((s) => name === `${s}.mp3`);
      files[pathname] = `${info.size}-${Math.round(info.mtimeMs)}${stem ? "-leve" : ""}`;
      if (files[pathname] === before.files[pathname]) continue;
      const body = stem ? await lightCopy(file, stem) : await readFile(file);
      await put(pathname, body, { access: "private", contentType, allowOverwrite: true });
    }
  }

  // Uma música que está sendo refeita aqui continua no site como estava.
  const redoing = before.songs.filter((old) => local.some((s) => s.id === old.id && s.step !== "ready"));
  for (const { id } of redoing) {
    for (const name of Object.keys(FILES)) {
      const pathname = blobPath(id, name);
      if (before.files[pathname]) files[pathname] = before.files[pathname];
    }
  }

  const after = JSON.stringify({ songs: [...ready, ...redoing].sort((a, b) => b.createdAt - a.createdAt), files });
  if (after !== JSON.stringify(before)) {
    await put(LIBRARY, after, { access: "private", contentType: "application/json", allowOverwrite: true });
  }

  for (const { id } of before.songs.filter((old) => !local.some((s) => s.id === old.id))) {
    const { blobs } = await list({ prefix: blobPath(id, "") });
    if (blobs.length) await del(blobs.map((b) => b.url));
  }
}

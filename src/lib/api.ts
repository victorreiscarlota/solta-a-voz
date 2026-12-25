/** fetch para as rotas do app: devolve o JSON ou lança a mensagem de erro que a rota mandou. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error(
      location.hostname === "localhost"
        ? "O app não respondeu. Veja se ele ainda está rodando no terminal."
        : "O site não respondeu. Confira a internet e tente de novo.",
    );
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? "Algo deu errado. Tente de novo.");
  return body as T;
}

export const sendJson = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

import { fail } from "@/lib/http";
import type { SearchResult } from "@/lib/types";
import { runWorker } from "@/lib/worker";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query) return fail("Digite o nome de uma música.");
  try {
    return Response.json(await runWorker<SearchResult[]>("search", { query }, { signal: request.signal }));
  } catch (error) {
    return fail(error, 502);
  }
}

import Home from "@/components/home";
import { CLOUD } from "@/lib/cloud";
import { allSongs } from "@/lib/library";
import { publishSoon } from "@/lib/publish";
import { wakeQueue } from "@/lib/queue";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!CLOUD) {
    wakeQueue();
    publishSoon(); // completa uma cópia que tenha falhado
  }
  return <Home initialSongs={structuredClone(await allSongs())} cloud={CLOUD} />;
}

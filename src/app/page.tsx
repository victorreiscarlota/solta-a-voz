import Home from "@/components/home";
import { wakeQueue } from "@/lib/queue";
import { listSongs } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function Page() {
  wakeQueue();
  return <Home initialSongs={structuredClone(listSongs())} />;
}

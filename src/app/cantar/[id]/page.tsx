import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Stage from "@/components/stage";
import { getSong, readLyrics } from "@/lib/store";

export async function generateMetadata({ params }: PageProps<"/cantar/[id]">): Promise<Metadata> {
  const song = getSong((await params).id);
  return { title: song ? `${song.title} | Solte a Voz` : "Solte a Voz" };
}

export default async function Page({ params }: PageProps<"/cantar/[id]">) {
  const song = getSong((await params).id);
  if (!song) notFound();
  if (song.step !== "ready") redirect("/");
  return <Stage song={structuredClone(song)} initialLyrics={await readLyrics(song.id)} />;
}

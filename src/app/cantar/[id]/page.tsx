import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Stage from "@/components/stage";
import { CLOUD } from "@/lib/cloud";
import { findSong, songLyrics } from "@/lib/library";

export async function generateMetadata({ params }: PageProps<"/cantar/[id]">): Promise<Metadata> {
  const song = await findSong((await params).id);
  return { title: song ? `${song.title} | Solte a Voz` : "Solte a Voz" };
}

export default async function Page({ params }: PageProps<"/cantar/[id]">) {
  const song = await findSong((await params).id);
  if (!song) notFound();
  if (song.step !== "ready") redirect("/");
  return <Stage song={structuredClone(song)} initialLyrics={await songLyrics(song.id)} cloud={CLOUD} />;
}

import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-medium">Essa música não está aqui</h1>
      <Link href="/" className="justify-self-center text-soft underline underline-offset-4 transition-colors duration-150 hover:text-text">
        Ver suas músicas
      </Link>
    </main>
  );
}

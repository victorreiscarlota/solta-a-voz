import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PasswordForm from "@/components/password-form";
import Wordmark from "@/components/wordmark";
import { rightPassword, SESSION, SESSION_DAYS, sessionToken } from "@/lib/auth";
import { CLOUD } from "@/lib/cloud";

export const metadata: Metadata = { title: "Entrar | Solte a Voz", robots: { index: false } };
export const dynamic = "force-dynamic";

async function enter(_: string | null, form: FormData): Promise<string | null> {
  "use server";
  if (!rightPassword(String(form.get("password") ?? ""))) {
    // Deixa lento o chute de senha em sequência
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return "Senha errada. Tente de novo.";
  }
  (await cookies()).set(SESSION, sessionToken(), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: SESSION_DAYS * 86400,
  });
  redirect("/");
}

export default function Page() {
  if (!CLOUD) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-[400px] flex-col px-4 pt-[34dvh]">
      <Wordmark />
      <PasswordForm enter={enter} />
    </main>
  );
}

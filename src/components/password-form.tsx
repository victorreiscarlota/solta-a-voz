"use client";

import { useActionState } from "react";

export default function PasswordForm({ enter }: { enter: (before: string | null, form: FormData) => Promise<string | null> }) {
  const [error, action, waiting] = useActionState(enter, null);
  return (
    <form action={action} className="mt-5">
      <div className="flex h-13 items-center rounded-xl border border-line bg-raised p-1 outline-offset-2 outline-soft has-[input:focus-visible]:outline-2">
        <input
          type="password"
          name="password"
          aria-label="Senha"
          placeholder="Senha"
          autoComplete="current-password"
          autoFocus
          required
          className="h-full min-w-0 flex-1 px-3 outline-none placeholder:text-soft"
        />
        <button
          disabled={waiting}
          className="h-full rounded-lg bg-accent px-4 font-medium text-bg transition-[background-color,opacity] duration-150 hover:opacity-90 disabled:bg-transparent disabled:text-soft"
        >
          {waiting ? "Entrando…" : "Entrar"}
        </button>
      </div>
      {error && !waiting && (
        <p role="alert" className="mt-4 text-error">
          {error}
        </p>
      )}
    </form>
  );
}

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// A senha única do site publicado. No computador, o app abre sem senha.

export const SESSION = "sessao";
export const SESSION_DAYS = 180;

const password = () => process.env.SITE_PASSWORD;
const digest = (text: string) => createHash("sha256").update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** Trocar a senha invalida as sessões antigas. */
export const sessionToken = () => createHmac("sha256", password()!).update("solte-a-voz").digest("hex");

/** Sem senha configurada ninguém entra, em vez de todo mundo entrar. */
export const rightPassword = (text: string) => !!password() && same(text, password()!);

export const validSession = (token: string | undefined) => !!password() && !!token && same(token, sessionToken());

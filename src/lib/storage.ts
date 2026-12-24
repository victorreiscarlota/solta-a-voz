/** Lembra uma escolha entre uma visita e outra. Sem armazenamento (servidor, modo privado), vale o padrão. */
export function recall<T>(key: string, standard: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? standard : (JSON.parse(saved) as T);
  } catch {
    return standard;
  }
}

export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {} // só não fica lembrado
}

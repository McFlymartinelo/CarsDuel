/**
 * Frein anti-robot : nombre d'actions par joueur sur une minute glissante.
 * En mémoire, donc par processus : il coupe les rafales, sans limiter un joueur
 * normal ni plafonner le nombre de duels par jour.
 */
export const ACTIONS_PER_MINUTE = 90;
const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

export function allowAction(userId: string, now: number = Date.now()): boolean {
  const recent = (hits.get(userId) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= ACTIONS_PER_MINUTE) {
    hits.set(userId, recent);
    return false;
  }
  recent.push(now);
  hits.set(userId, recent);
  if (hits.size > 5_000) {
    for (const [id, list] of hits) if (now - list[list.length - 1] >= WINDOW_MS) hits.delete(id);
  }
  return true;
}

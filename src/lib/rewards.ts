import "server-only";
import { withAdmin } from "@/lib/db";

// Une clôture de classement n'a pas besoin d'être tentée à chaque navigation.
let settledUntil = 0;

/** Verse les primes des semaines et mois déjà clos. Idempotent, rapide si rien n'est dû. */
export async function settleLeaderboardRewards() {
  if (Date.now() < settledUntil) return;
  // Posé avant l'appel : un échec ou un afflux de visites ne relance pas la clôture à chaque page.
  settledUntil = Date.now() + 30_000;
  await withAdmin((c) => c.query("select public.settle_leaderboard_rewards()"));
}

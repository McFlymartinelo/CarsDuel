import { parseTrustedProxyCount } from "./client-ip.ts";
import { resolveOtpPepper } from "./otp.ts";
import { resolveOtpJwtSecret } from "./otp-token.ts";

type Env = Record<string, string | undefined>;

/**
 * Contrôles de configuration au démarrage en production.
 * `errors` empêche de démarrer ; `warnings` est seulement journalisé.
 */
export function checkProductionConfig(env: Env): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = { ...env, NODE_ENV: "production" };

  if (!env.DATABASE_URL?.trim()) errors.push("DATABASE_URL est manquant.");
  if (parseTrustedProxyCount(env.TRUSTED_PROXY_COUNT) < 1) {
    errors.push(
      "TRUSTED_PROXY_COUNT doit valoir au moins 1 (nombre de proxies devant l'application). " +
        "Sans lui, tous les visiteurs partagent la même limite d'inscriptions et de connexions.",
    );
  }
  for (const check of [() => resolveOtpPepper(production), () => resolveOtpJwtSecret(production)]) {
    try {
      check();
    } catch (e) {
      errors.push((e as Error).message);
    }
  }

  if (!env.SMTP_URL?.trim() && !env.SMTP_HOST?.trim()) {
    warnings.push("SMTP non configuré : inscription, mot de passe oublié et changement d'e-mail sont indisponibles.");
  }
  if (!env.APP_URL?.trim()) warnings.push("APP_URL manquant : liens de partage et plan du site incorrects.");
  if (!env.LEGAL_EDITOR?.trim() || !env.LEGAL_CONTACT_EMAIL?.trim() || !env.LEGAL_HOST?.trim()) {
    warnings.push("LEGAL_EDITOR, LEGAL_CONTACT_EMAIL ou LEGAL_HOST manquant : pages légales incomplètes.");
  }
  if (!env.VAPID_PUBLIC_KEY?.trim() || !env.VAPID_PRIVATE_KEY?.trim()) {
    warnings.push("Clés VAPID absentes : notifications désactivées.");
  }
  return { errors, warnings };
}

/** Journalise le résultat et arrête le processus : l'hébergeur voit tout de suite l'échec. */
export function enforceProductionConfig(): void {
  const { errors, warnings } = checkProductionConfig(process.env);
  for (const warning of warnings) console.warn(`[config] ${warning}`);
  if (errors.length === 0) return;
  console.error(`[config] Démarrage refusé :\n- ${errors.join("\n- ")}`);
  process.exit(1);
}

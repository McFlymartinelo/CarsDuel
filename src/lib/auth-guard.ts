import "server-only";
import { headers } from "next/headers";
import type { PoolClient } from "pg";
import { withAdmin } from "@/lib/db";
import { clearAuthAttempts, countAuthAttempts, maybePurgeAuthAttempts, recordAuthAttempt } from "@/lib/auth-attempts";
import { authLimits } from "@/lib/auth-limits";
import { resolveClientIp } from "@/lib/client-ip";
import { suspensionMessage } from "@/lib/moderation";
import { verifyPassword } from "@/lib/password";
import { legalInfo } from "@/lib/site";

/** IP client fiable selon TRUSTED_PROXY_COUNT (cf. src/lib/client-ip.ts), sinon "unknown". */
export async function clientIp(): Promise<string> {
  const fwd = (await headers()).get("x-forwarded-for");
  return resolveClientIp(fwd, process.env.TRUSTED_PROXY_COUNT);
}

/** Compte un envoi de code (par IP et par adresse). `false` si un plafond est atteint. */
export async function reserveOtpSend(c: PoolClient, ip: string, email: string): Promise<boolean> {
  const limits = authLimits();
  const key = email.toLowerCase();
  await maybePurgeAuthAttempts(c);
  if (await countAuthAttempts(c, "otp_send_ip", ip, limits.otpWindow) >= limits.otpSendIp) return false;
  if (await countAuthAttempts(c, "otp_send_email", key, "1 hour") >= limits.otpSendEmail) return false;
  await recordAuthAttempt(c, "otp_send_ip", ip);
  await recordAuthAttempt(c, "otp_send_email", key);
  return true;
}

/** Vérifie le mot de passe actuel d'un joueur connecté, avec un nombre d'essais limité. */
export async function checkCurrentPassword(userId: string, password: string): Promise<string | null> {
  const limits = authLimits();
  // L'essai est compté avant la vérification : des requêtes simultanées ne passent pas à côté.
  const stored = await withAdmin(async (c) => {
    if (await countAuthAttempts(c, "password_check", userId, limits.loginWindow) >= limits.passwordCheck) return null;
    await recordAuthAttempt(c, "password_check", userId);
    const { rows } = await c.query<{ password_hash: string }>("select password_hash from users where id = $1", [userId]);
    return rows[0]?.password_hash ?? "";
  });
  if (stored === null) return "Trop de tentatives, réessayez plus tard.";
  if (!(await verifyPassword(password, stored))) return "Mot de passe actuel incorrect.";
  await withAdmin((c) => clearAuthAttempts(c, "password_check", userId));
  return null;
}

/** Message à afficher si le compte est suspendu, sinon `null`. À appeler après preuve d'identité. */
export async function suspensionNotice(userId: string): Promise<string | null> {
  const { rows } = await withAdmin((c) =>
    c.query<{ until: string | null; reason: string }>(
      "select until, reason from suspensions where user_id = $1 and (until is null or until > now())",
      [userId],
    ),
  );
  return rows[0] ? suspensionMessage(rows[0], legalInfo().contact) : null;
}

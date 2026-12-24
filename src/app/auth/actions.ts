"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { PoolClient } from "pg";
import { withAdmin } from "@/lib/db";
import { createSession, destroySession } from "@/lib/session";
import { fakePasswordHash, hashPassword, verifyPassword } from "@/lib/password";
import { authLimits } from "@/lib/auth-limits";
import { clientIp, reserveOtpSend, suspensionNotice } from "@/lib/auth-guard";
import {
  clearAuthAttempts,
  countAuthAttempts,
  maybePurgeAuthAttempts,
  recordAuthAttempt,
} from "@/lib/auth-attempts";
import {
  generateOtpCode,
  hashOtpCode,
  isOtpCodeFormat,
  maskEmail,
  otpEchoEnabled,
  otpEnabled,
  resolveOtpPepper,
  resendCooldownRemaining,
} from "@/lib/otp";
import { consumeOtp, getOtp, issueOtp, purgeExpiredOtps } from "@/lib/otp-store";
import { OTP_TOKEN_ERROR, readOtpToken, signOtpToken } from "@/lib/otp-token";
import { MailerError, mailerConfigured, sendOtpEmail } from "@/lib/mailer";
import { normalizeEmail, validateEmail, validatePassword, validateUsername } from "@/lib/validation";
import type { ActionState } from "@/lib/types";
import type { OtpChallenge, OtpFlow, OtpPurpose, OtpResendData, OtpVerifyData, CredentialsData, ResetChallenge } from "@/lib/auth-types";

const BLOCKED = "Trop de tentatives, réessayez plus tard.";
const SIGNUP_GENERIC =
  "Impossible de créer le compte avec ces informations. Déjà inscrit ? Connectez-vous ou réinitialisez votre mot de passe.";
const UNAVAILABLE = "La vérification est indisponible. Réessayez plus tard.";
const BAD_CREDENTIALS = "Email ou mot de passe incorrect.";
const UNVERIFIED_EMAIL = "Votre adresse e-mail n'est pas encore vérifiée. Reprenez l'inscription pour recevoir un nouveau code.";
const INVALID_OTP = "Code incorrect ou expiré. Demandez un nouveau code.";

function mailErrorMessage(error: unknown): string {
  if (error instanceof MailerError) return error.userMessage;
  return "Impossible d'envoyer le code de vérification. Réessayez dans un instant.";
}

function optionalDevOtp(code: string): string | undefined {
  return otpEchoEnabled() ? code : undefined;
}

function retryAfterSeconds(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1000));
}

/**
 * Marque l'e-mail vérifié et attribue le kit de départ, une seule fois.
 * Idempotent : `returning id` garantit une seule attribution même en cas de
 * double soumission concurrente.
 */
async function markVerified(c: PoolClient, userId: string): Promise<void> {
  const { rowCount } = await c.query(
    "update users set email_verified = true where id = $1 and email_verified = false returning id",
    [userId],
  );
  if ((rowCount ?? 0) > 0) {
    await c.query("select private.grant_starter_kit($1)", [userId]);
  }
}

async function activateAccount(userId: string): Promise<void> {
  await withAdmin((c) => markVerified(c, userId));
}

/**
 * Émet un OTP et l'envoie. Compte systématiquement un envoi `otp_send_ip`.
 * Aucune session n'est créée à ce stade.
 */
async function issueChallenge(
  userId: string,
  email: string,
  purpose: OtpPurpose,
  ip: string,
): Promise<ActionState<OtpChallenge>> {
  const limits = authLimits();

  if (!(await withAdmin((c) => reserveOtpSend(c, ip, email)))) return { ok: false, message: BLOCKED };

  const code = generateOtpCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + limits.otpTtlMs);

  let otpToken: string;
  let pepper: string;
  try {
    // Valider les secrets avant tout envoi : une configuration incomplète ne
    // doit ni créer de session ni expédier un code inutilisable.
    otpToken = signOtpToken(userId, purpose);
    pepper = resolveOtpPepper();
  } catch (error) {
    console.error("[auth] configuration OTP invalide", error instanceof Error ? error.message : "");
    return { ok: false, message: "La vérification est indisponible. Réessayez plus tard." };
  }

  try {
    await withAdmin((c) =>
      issueOtp(c, {
        userId,
        email,
        purpose,
        codeHash: hashOtpCode(code, pepper),
        expiresAt,
        createdAt: now,
      }),
    );
  } catch (error) {
    console.error("[auth] émission OTP impossible", error instanceof Error ? error.message : "");
    return { ok: false, message: "La vérification est indisponible. Réessayez plus tard." };
  }

  if (Math.random() < 1 / 50) {
    void withAdmin((c) => purgeExpiredOtps(c)).catch(() => {});
  }

  try {
    await sendOtpEmail(email, code, purpose);
  } catch (error) {
    // Le compte reste non vérifié : la connexion ou le renvoi permettent de reprendre.
    return { ok: false, message: mailErrorMessage(error) };
  }

  return {
    ok: true,
    data: {
      needsOtp: true,
      otpToken,
      emailMasked: maskEmail(email),
      purpose,
      retryAfter: retryAfterSeconds(limits.otpResendMs),
      devOtp: optionalDevOtp(code),
    },
  };
}

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState<CredentialsData>> {
  const email = normalizeEmail(formData.get("email"));
  const password = String(formData.get("password") ?? "");
  const ip = await clientIp();
  const limits = authLimits();

  const pairKey = `${email}|${ip}`;

  const allowed = await withAdmin(async (c) => {
    await maybePurgeAuthAttempts(c);
    if (await countAuthAttempts(c, "login_ip", ip, limits.loginWindow) >= limits.loginIp) return false;
    await recordAuthAttempt(c, "login_ip", ip);
    // 5 échecs bloquent le couple e-mail + IP ; le plafond par e-mail seul est haut
    // pour qu'un tiers ne puisse pas fermer la porte au vrai joueur.
    if (await countAuthAttempts(c, "login_fail_pair", pairKey, limits.loginWindow) >= limits.loginFailPair) return false;
    return await countAuthAttempts(c, "login_fail_email", email, limits.loginWindow) < limits.loginFailEmail;
  });
  if (!allowed) return { ok: false, message: BLOCKED };

  const { rows } = await withAdmin((c) =>
    c.query<{
      id: string;
      email: string;
      password_hash: string;
      email_verified: boolean;
      username: string | null;
    }>(
      `select u.id, u.email, u.password_hash, u.email_verified, p.username
         from users u
         left join profiles p on p.id = u.id
        where lower(u.email) = lower($1) limit 1`,
      [email],
    ),
  );
  const user = rows[0];

  // Même message et même coût scrypt que l'e-mail existe ou non.
  const ok = await verifyPassword(password, user?.password_hash ?? fakePasswordHash());
  if (!user || !ok) {
    await withAdmin(async (c) => {
      await recordAuthAttempt(c, "login_fail_pair", pairKey);
      await recordAuthAttempt(c, "login_fail_email", email);
    });
    return { ok: false, message: BAD_CREDENTIALS };
  }

  await withAdmin(async (c) => {
    await clearAuthAttempts(c, "login_fail_pair", pairKey);
    await clearAuthAttempts(c, "login_fail_email", email);
  });

  // L'OTP sert uniquement à confirmer l'adresse lors de l'inscription.
  // Les anciens comptes non vérifiés peuvent reprendre le parcours d'inscription
  // pour recevoir un nouveau code, mais une connexion ne déclenche jamais d'OTP.
  if (!user.email_verified) {
    if (otpEnabled()) return { ok: false, message: UNVERIFIED_EMAIL };
    // Pause d'inscription : rendre le compte actif comme avant.
    await activateAccount(user.id);
  }

  const suspended = await suspensionNotice(user.id);
  if (suspended) return { ok: false, message: suspended };

  await createSession(user.id);
  return {
    ok: true,
    data: { redirectTo: "/garage", username: user.username ?? undefined },
  };
}

export async function signUp(_prev: ActionState, formData: FormData): Promise<ActionState<CredentialsData>> {
  const username = String(formData.get("username") ?? "").trim();
  const email = normalizeEmail(formData.get("email"));
  const password = String(formData.get("password") ?? "");
  const ip = await clientIp();
  const limits = authLimits();
  const otpOn = otpEnabled();

  const emailError = validateEmail(email);
  if (emailError) return { ok: false, message: emailError };
  const passwordError = validatePassword(password);
  if (passwordError) return { ok: false, message: passwordError };

  const limited = await withAdmin(async (c) => {
    await maybePurgeAuthAttempts(c);
    if (await countAuthAttempts(c, "signup_ip", ip, limits.signupWindow) >= limits.signupIp) {
      return true;
    }
    await recordAuthAttempt(c, "signup_ip", ip);
    return false;
  });
  if (limited) return { ok: false, message: BLOCKED };

  const existing = (
    await withAdmin((c) =>
      c.query<{ id: string; email: string; password_hash: string; email_verified: boolean }>(
        `select id, email, password_hash, email_verified
           from users where lower(email) = lower($1) limit 1`,
        [email],
      ),
    )
  ).rows[0];

  if (existing) {
    const matches = await verifyPassword(password, existing.password_hash);
    if (!existing.email_verified && matches) {
      // Récupération d'une inscription interrompue avant validation de l'OTP :
      // le pseudo fourni n'a pas à correspondre au compte existant.
      if (!otpOn) {
        await activateAccount(existing.id);
        await createSession(existing.id);
        return { ok: true, data: { redirectTo: "/garage?bienvenue=1" } };
      }
      return issueChallenge(existing.id, existing.email, "register", ip);
    }
    if (existing.email_verified) return { ok: false, message: SIGNUP_GENERIC };
    // Adresse jamais confirmée, autre mot de passe : l'inscription repart de zéro
    // sous un nouvel identifiant (voir plus bas). Un code déjà envoyé ne peut donc
    // pas valider un compte dont quelqu'un d'autre connaît le mot de passe.
  }

  // Le pseudo n'est vérifié que pour une création réelle : une reprise de
  // compte non vérifié ne doit pas être bloquée par un pseudo déjà pris.
  const usernameError = validateUsername(username);
  if (usernameError) return { ok: false, message: usernameError };

  const hash = await hashPassword(password);
  let userId: string;
  try {
    userId = await withAdmin(async (c: PoolClient) => {
      if (existing) {
        await c.query("delete from users where id = $1 and email_verified = false", [existing.id]);
      }
      const { rows } = await c.query<{ id: string }>(
        `insert into users (email, password_hash, email_verified)
         values ($1, $2, $3) returning id`,
        [email, hash, !otpOn],
      );
      await c.query("insert into profiles (id, username) values ($1, $2)", [rows[0].id, username]);
      // Sans OTP, le compte est actif tout de suite : le kit part dans la même
      // transaction. Avec OTP, pas de kit tant que l'e-mail n'est pas vérifié.
      if (!otpOn) {
        await c.query("select private.grant_starter_kit($1)", [rows[0].id]);
      }
      return rows[0].id;
    });
  } catch (e) {
    const err = e as { code?: string; constraint?: string; message?: string; stack?: string };
    if (err.code === "23505" && err.constraint?.includes("username")) {
      return { ok: false, message: "Ce pseudo est déjà pris." };
    }
    if (err.code === "23505" && err.constraint?.includes("email")) {
      // Deux inscriptions simultanées : une seule passe, l'autre peut réessayer.
      return { ok: false, message: SIGNUP_GENERIC };
    }
    if (err.code !== "23505") console.error("[signUp]", err.message ?? "", err.code ?? "", err.stack ?? "");
    return { ok: false, message: SIGNUP_GENERIC };
  }

  if (!otpOn) {
    // Compte déjà activé et kit versé dans la transaction d'inscription.
    await createSession(userId);
    return { ok: true, data: { redirectTo: "/garage?bienvenue=1" } };
  }

  return issueChallenge(userId, email, "register", ip);
}

/** Renvoi d'un code : cooldown de 30 s pour le même (userId, purpose). */
export async function resendOtp(otpToken: string): Promise<ActionState<OtpResendData>> {
  const parsed = readOtpToken(otpToken);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const purpose = parsed.otpPurpose;
  // La réinitialisation a son propre parcours, qui ne révèle pas si le compte existe.
  if (purpose === "reset") return { ok: false, message: OTP_TOKEN_ERROR };

  const ip = await clientIp();
  const limits = authLimits();

  const user = (
    await withAdmin((c) =>
      c.query<{ email: string }>("select email from users where id = $1", [parsed.userId]),
    )
  ).rows[0];
  if (!user) return { ok: false, message: OTP_TOKEN_ERROR };

  const existing = await withAdmin((c) => getOtp(c, parsed.userId, parsed.otpPurpose));
  if (existing) {
    const remaining = resendCooldownRemaining(existing.created_at, Date.now(), limits.otpResendMs);
    if (remaining > 0) {
      const retryAfter = retryAfterSeconds(remaining);
      return {
        ok: false,
        message: `Patientez encore ${retryAfter} s avant de demander un nouveau code.`,
        data: {
          retryAfter,
          otpToken,
          emailMasked: maskEmail(user.email),
          purpose,
        },
      };
    }
  }

  const code = generateOtpCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + limits.otpTtlMs);

  let nextToken: string;
  let pepper: string;
  try {
    nextToken = signOtpToken(parsed.userId, parsed.otpPurpose);
    pepper = resolveOtpPepper();
  } catch (error) {
    console.error("[auth] configuration OTP invalide", error instanceof Error ? error.message : "");
    return { ok: false, message: "La vérification est indisponible. Réessayez plus tard." };
  }
  const codeHash = hashOtpCode(code, pepper);

  const limited = await withAdmin(async (c) => {
    if (!(await reserveOtpSend(c, ip, user.email))) return true;
    await issueOtp(c, {
      userId: parsed.userId,
      email: user.email,
      purpose: parsed.otpPurpose,
      codeHash,
      expiresAt,
      createdAt: now,
    });
    return false;
  });
  if (limited) return { ok: false, message: BLOCKED };

  if (Math.random() < 1 / 50) {
    void withAdmin((c) => purgeExpiredOtps(c)).catch(() => {});
  }

  try {
    await sendOtpEmail(user.email, code, parsed.otpPurpose);
  } catch (error) {
    return { ok: false, message: mailErrorMessage(error) };
  }

  return {
    ok: true,
    data: {
      otpToken: nextToken,
      emailMasked: maskEmail(user.email),
      purpose,
      retryAfter: retryAfterSeconds(limits.otpResendMs),
      devOtp: optionalDevOtp(code),
    },
  };
}

/**
 * Vérifie le code, marque le compte vérifié (une seule fois), attribue le kit
 * de départ (une seule fois) puis crée la session opaque.
 *
 * `flow` vient du parcours UI (inscription ou connexion) et ne sert qu'à choisir
 * une redirection interne fixe ; aucune URL client n'est acceptée.
 */
export async function verifyOtp(
  otpToken: string,
  code: string,
  flow: OtpFlow,
): Promise<ActionState<OtpVerifyData>> {
  if (flow !== "register" && flow !== "login") {
    return { ok: false, message: OTP_TOKEN_ERROR };
  }

  const parsed = readOtpToken(otpToken);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  if (parsed.otpPurpose === "reset" || (flow === "register" && parsed.otpPurpose !== "register")) {
    return { ok: false, message: OTP_TOKEN_ERROR };
  }

  const ip = await clientIp();
  const limits = authLimits();
  const limited = await withAdmin(async (c) => {
    await maybePurgeAuthAttempts(c);
    if (await countAuthAttempts(c, "otp_verify_ip", ip, limits.otpWindow) >= limits.otpVerifyIp) {
      return true;
    }
    await recordAuthAttempt(c, "otp_verify_ip", ip);
    return false;
  });
  if (limited) return { ok: false, message: BLOCKED };

  const normalized = String(code ?? "").replace(/\D/g, "");
  if (!isOtpCodeFormat(normalized)) {
    return { ok: false, message: "Saisissez les 6 chiffres du code." };
  }

  let pepper: string;
  try {
    pepper = resolveOtpPepper();
  } catch (error) {
    console.error("[auth] pepper OTP indisponible", error instanceof Error ? error.message : "");
    return { ok: false, message: "La vérification est indisponible. Réessayez plus tard." };
  }

  const verified = await withAdmin(async (c) => {
    if (!(await consumeOtp(c, parsed.userId, parsed.otpPurpose, normalized, pepper))) return false;
    await markVerified(c, parsed.userId);
    return true;
  });

  if (!verified) return { ok: false, message: INVALID_OTP };

  const suspended = await suspensionNotice(parsed.userId);
  if (suspended) return { ok: false, message: suspended };

  await createSession(parsed.userId);

  // Redirection interne fixe, choisie côté serveur.
  const redirectTo = flow === "register" ? "/garage?bienvenue=1" : "/garage";
  return { ok: true, data: { redirectTo } };
}

/**
 * Mot de passe oublié, étape 1. La réponse est la même que l'adresse soit connue
 * ou non ; l'écriture et l'envoi partent après la réponse pour ne rien trahir
 * par le temps de calcul.
 */
export async function requestPasswordReset(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState<ResetChallenge>> {
  const email = normalizeEmail(formData.get("email"));
  const emailError = validateEmail(email);
  if (emailError) return { ok: false, message: emailError };
  if (process.env.NODE_ENV === "production" && !mailerConfigured()) return { ok: false, message: UNAVAILABLE };

  const ip = await clientIp();
  const limits = authLimits();
  if (!(await withAdmin((c) => reserveOtpSend(c, ip, email)))) return { ok: false, message: BLOCKED };

  const user = (
    await withAdmin((c) =>
      c.query<{ id: string; email: string }>("select id, email from users where lower(email) = $1 limit 1", [email]),
    )
  ).rows[0];

  const code = generateOtpCode();
  let otpToken: string;
  let codeHash: string;
  try {
    otpToken = signOtpToken(user?.id ?? randomUUID(), "reset");
    codeHash = hashOtpCode(code, resolveOtpPepper());
  } catch (error) {
    console.error("[auth] configuration OTP invalide", error instanceof Error ? error.message : "");
    return { ok: false, message: UNAVAILABLE };
  }

  if (user) {
    const now = new Date();
    after(async () => {
      try {
        await withAdmin((c) =>
          issueOtp(c, {
            userId: user.id,
            email: user.email,
            purpose: "reset",
            codeHash,
            expiresAt: new Date(now.getTime() + limits.otpTtlMs),
            createdAt: now,
          }),
        );
        await sendOtpEmail(user.email, code, "reset");
      } catch (error) {
        console.error("[auth] réinitialisation non envoyée", error instanceof Error ? error.message : "");
      }
    });
  }

  return {
    ok: true,
    data: { otpToken, emailMasked: maskEmail(email), devOtp: user ? optionalDevOtp(code) : undefined },
  };
}

/**
 * Mot de passe oublié, étape 2 : le code prouve la possession de l'adresse.
 * Toutes les sessions existantes sont fermées, puis une nouvelle est ouverte.
 */
export async function resetPassword(_prev: ActionState, formData: FormData): Promise<ActionState<OtpVerifyData>> {
  const parsed = readOtpToken(String(formData.get("otp_token") ?? ""));
  if (!parsed.ok || parsed.otpPurpose !== "reset") {
    return { ok: false, message: "Demande expirée : recommencez depuis le début." };
  }
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (!isOtpCodeFormat(code)) return { ok: false, message: "Saisissez les 6 chiffres du code." };
  const password = String(formData.get("password") ?? "");
  const passwordError = validatePassword(password);
  if (passwordError) return { ok: false, message: passwordError };

  const ip = await clientIp();
  const limits = authLimits();
  const allowed = await withAdmin(async (c) => {
    if (await countAuthAttempts(c, "otp_verify_ip", ip, limits.otpWindow) >= limits.otpVerifyIp) return false;
    await recordAuthAttempt(c, "otp_verify_ip", ip);
    return true;
  });
  if (!allowed) return { ok: false, message: BLOCKED };

  let pepper: string;
  try {
    pepper = resolveOtpPepper();
  } catch (error) {
    console.error("[auth] pepper OTP indisponible", error instanceof Error ? error.message : "");
    return { ok: false, message: UNAVAILABLE };
  }

  const hash = await hashPassword(password);
  const result = await withAdmin(async (c) => {
    if (!(await consumeOtp(c, parsed.userId, "reset", code, pepper))) return null;
    const { rows } = await c.query<{ email: string; email_verified: boolean }>(
      "select email, email_verified from users where id = $1",
      [parsed.userId],
    );
    if (!rows[0]) return null;
    await c.query("update users set password_hash = $1 where id = $2", [hash, parsed.userId]);
    await c.query("delete from sessions where user_id = $1", [parsed.userId]);
    await markVerified(c, parsed.userId);
    await c.query(
      "delete from auth_attempts where (kind = 'login_fail_email' and key = $1) or (kind = 'login_fail_pair' and key = $1 || '|' || $2)",
      [rows[0].email.toLowerCase(), ip],
    );
    return { firstTime: !rows[0].email_verified };
  });
  if (!result) return { ok: false, message: INVALID_OTP };

  const suspended = await suspensionNotice(parsed.userId);
  if (suspended) return { ok: false, message: suspended };

  await createSession(parsed.userId);
  return { ok: true, data: { redirectTo: result.firstTime ? "/garage?bienvenue=1" : "/garage" } };
}

export async function signOut() {
  await destroySession();
  redirect("/auth/login");
}

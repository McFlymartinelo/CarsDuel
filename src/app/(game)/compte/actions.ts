"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { withAdmin } from "@/lib/db";
import { checkCurrentPassword, clientIp, reserveOtpSend } from "@/lib/auth-guard";
import { authLimits } from "@/lib/auth-limits";
import type { EmailChangeData } from "@/lib/auth-types";
import { mailerConfigured, sendEmailChangedNotice, sendOtpEmail } from "@/lib/mailer";
import { generateOtpCode, hashOtpCode, isOtpCodeFormat, maskEmail, otpEchoEnabled, otpEnabled, resolveOtpPepper } from "@/lib/otp";
import { consumeOtp, issueOtp } from "@/lib/otp-store";
import { hashPassword } from "@/lib/password";
import { destroySession, invalidateOtherSessions } from "@/lib/session";
import { normalizeEmail, validateEmail, validatePassword, validateUsername } from "@/lib/validation";
import type { ActionState } from "@/lib/types";

function unique(e: unknown, needle: string) {
  const err = e as { code?: string; constraint?: string };
  return err.code === "23505" && (err.constraint?.includes(needle) ?? false);
}

export async function updateUsername(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireUser();
  const username = String(formData.get("username") ?? "").trim();
  const usernameError = validateUsername(username);
  if (usernameError) return { ok: false, message: usernameError };
  if (username === user.username) return { ok: true, message: "Pseudo inchangé." };

  try {
    const locked = await withAdmin(async (c) => {
      const { rowCount } = await c.query(
        `select 1 from admin_log where target_id = $1 and action = 'rename' and created_at > now() - interval '30 days'`,
        [user.id],
      );
      if (rowCount) return true;
      await c.query("update profiles set username = $1 where id = $2", [username, user.id]);
      return false;
    });
    if (locked) return { ok: false, message: "Votre pseudo a été modifié par la modération : vous pourrez le changer 30 jours après." };
  } catch (e) {
    if (unique(e, "username")) return { ok: false, message: "Ce pseudo est déjà pris." };
    console.error("[updateUsername]", e);
    return { ok: false, message: "Impossible de modifier le pseudo." };
  }

  revalidatePath("/", "layout");
  return { ok: true, message: "Pseudo mis à jour." };
}

const EMAIL_FAILED = "Impossible de modifier l'e-mail.";

/**
 * Applique la nouvelle adresse. Une inscription jamais confirmée ne bloque pas
 * l'adresse : elle est retirée au profit du joueur qui vient de prouver la sienne.
 */
async function applyEmail(userId: string, email: string, previous: string, check?: { code: string; pepper: string }) {
  try {
    const changed = await withAdmin(async (c) => {
      let target = email;
      if (check) {
        const otp = await consumeOtp(c, userId, "email_change", check.code, check.pepper);
        if (!otp) return false;
        target = otp.email;
      }
      await c.query("delete from users where lower(email) = lower($1) and id <> $2 and email_verified = false", [target, userId]);
      await c.query("update users set email = $1 where id = $2", [target, userId]);
      return true;
    });
    if (!changed) return "Code incorrect ou expiré. Demandez un nouveau code.";
  } catch (e) {
    if (!unique(e, "email")) console.error("[updateEmail]", e);
    return EMAIL_FAILED;
  }
  after(() => sendEmailChangedNotice(previous));
  revalidatePath("/", "layout");
  return null;
}

/** Étape 1 : envoie un code à la nouvelle adresse. L'e-mail du compte ne change pas encore. */
export async function updateEmail(_prev: ActionState, formData: FormData): Promise<ActionState<EmailChangeData>> {
  const { user } = await requireUser();
  const email = normalizeEmail(formData.get("email"));
  const emailError = validateEmail(email);
  if (emailError) return { ok: false, message: emailError };
  const passwordError = await checkCurrentPassword(user.id, String(formData.get("current_password") ?? ""));
  if (passwordError) return { ok: false, message: passwordError };
  if (email === user.email.toLowerCase()) return { ok: true, message: "E-mail inchangé." };

  if (!otpEnabled()) {
    const error = await applyEmail(user.id, email, user.email);
    return error ? { ok: false, message: error } : { ok: true, message: "E-mail mis à jour." };
  }
  if (process.env.NODE_ENV === "production" && !mailerConfigured()) return { ok: false, message: EMAIL_FAILED };

  const ip = await clientIp();
  if (!(await withAdmin((c) => reserveOtpSend(c, ip, email)))) {
    return { ok: false, message: "Trop de tentatives, réessayez plus tard." };
  }

  const code = generateOtpCode();
  let codeHash: string;
  try {
    codeHash = hashOtpCode(code, resolveOtpPepper());
  } catch (e) {
    console.error("[updateEmail]", e instanceof Error ? e.message : "");
    return { ok: false, message: EMAIL_FAILED };
  }
  const now = new Date();
  // Après la réponse, et sans dire si l'adresse appartient déjà à un autre joueur.
  after(async () => {
    try {
      const free = await withAdmin(async (c) => {
        const { rowCount } = await c.query(
          "select 1 from users where lower(email) = $1 and email_verified and id <> $2",
          [email, user.id],
        );
        if (rowCount) return false;
        await issueOtp(c, {
          userId: user.id,
          email,
          purpose: "email_change",
          codeHash,
          expiresAt: new Date(now.getTime() + authLimits().otpTtlMs),
          createdAt: now,
        });
        return true;
      });
      if (free) await sendOtpEmail(email, code, "email_change");
    } catch (e) {
      console.error("[updateEmail] envoi impossible", e instanceof Error ? e.message : "");
    }
  });

  return {
    ok: true,
    data: { requestId: String(now.getTime()), emailMasked: maskEmail(email), devOtp: otpEchoEnabled() ? code : undefined },
  };
}

/** Étape 2 : le code reçu à la nouvelle adresse valide le changement. */
export async function confirmEmail(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireUser();
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (!isOtpCodeFormat(code)) return { ok: false, message: "Saisissez les 6 chiffres du code." };
  let pepper: string;
  try {
    pepper = resolveOtpPepper();
  } catch (e) {
    console.error("[confirmEmail]", e instanceof Error ? e.message : "");
    return { ok: false, message: EMAIL_FAILED };
  }
  const error = await applyEmail(user.id, "", user.email, { code, pepper });
  return error ? { ok: false, message: error } : { ok: true, message: "E-mail mis à jour." };
}

export async function updatePassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireUser();
  const current = String(formData.get("current_password") ?? "");
  const next = String(formData.get("password") ?? "");
  const again = String(formData.get("password_confirm") ?? "");
  const passwordError = validatePassword(next);
  if (passwordError) return { ok: false, message: passwordError };
  if (next !== again) return { ok: false, message: "Les deux mots de passe ne correspondent pas." };

  const currentError = await checkCurrentPassword(user.id, current);
  if (currentError) return { ok: false, message: currentError };

  const hash = await hashPassword(next);
  await withAdmin((c) => c.query("update users set password_hash = $1 where id = $2", [hash, user.id]));
  await invalidateOtherSessions(user.id);
  return { ok: true, message: "Mot de passe mis à jour." };
}

/** Supprime définitivement le compte et toutes ses données (cascades SQL). */
export async function deleteAccount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireUser();
  const current = String(formData.get("current_password") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "").trim();
  if (confirmation.toUpperCase() !== "SUPPRIMER") {
    return { ok: false, message: "Tapez SUPPRIMER pour confirmer la suppression." };
  }

  const currentError = await checkCurrentPassword(user.id, current);
  if (currentError) return { ok: false, message: currentError };

  try {
    await withAdmin((c) => c.query("delete from users where id = $1", [user.id]));
  } catch (e) {
    console.error("[deleteAccount]", e);
    return { ok: false, message: "La suppression a échoué. Réessayez dans un instant." };
  }
  await destroySession();
  redirect("/");
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, KeyRound, Lock, Mail } from "lucide-react";
import { ActionForm } from "@/components/ActionForm";
import type { OtpVerifyData, ResetChallenge } from "@/lib/auth-types";
import type { ActionState } from "@/lib/types";

type Action<T> = (prev: ActionState, formData: FormData) => Promise<ActionState<T>>;

/** Mot de passe oublié : adresse, puis code reçu et nouveau mot de passe. */
export function ResetPasswordPanel({
  requestReset,
  resetPassword,
}: {
  requestReset: Action<ResetChallenge>;
  resetPassword: Action<OtpVerifyData>;
}) {
  const router = useRouter();
  const [challenge, setChallenge] = useState<ResetChallenge | null>(null);

  return (
    <section className="auth-card auth-card-single">
      <div className="auth-form-side">
        <div className="auth-pane-head">
          <h2>{challenge ? "Nouveau mot de passe" : "Mot de passe oublié"}</h2>
          <p>
            {challenge ? (
              <>
                Si un compte existe pour <b>{challenge.emailMasked}</b>, un code à 6 chiffres vient d’y être envoyé.
                Pense à regarder dans les indésirables.
              </>
            ) : (
              "Indique l’adresse de ton compte : on t’envoie un code pour choisir un nouveau mot de passe."
            )}
          </p>
        </div>

        {challenge ? (
          <ActionForm
            key="reset"
            action={resetPassword}
            submitLabel={<>Changer le mot de passe <ArrowRight size={16} aria-hidden="true" /></>}
            submitClassName="auth-cta"
            variant="none"
            className="auth-form"
            onResult={(state) => {
              const data = state?.ok ? (state.data as OtpVerifyData | undefined) : undefined;
              if (!data?.redirectTo) return;
              router.replace(data.redirectTo);
              router.refresh();
            }}
          >
            <input type="hidden" name="otp_token" value={challenge.otpToken} />
            <div className="auth-field">
              <label className="auth-label" htmlFor="reset-code">Code reçu par e-mail</label>
              <div className="auth-control">
                <KeyRound size={15} aria-hidden="true" />
                <input
                  id="reset-code"
                  className="auth-input"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  maxLength={9}
                  placeholder="6 chiffres"
                  required
                  autoFocus
                />
              </div>
            </div>
            <div className="auth-field">
              <label className="auth-label" htmlFor="reset-password">Nouveau mot de passe</label>
              <div className="auth-control">
                <Lock size={15} aria-hidden="true" />
                <input
                  id="reset-password"
                  className="auth-input"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="8 caractères minimum"
                  minLength={8}
                  maxLength={128}
                  required
                />
              </div>
            </div>
          </ActionForm>
        ) : (
          <ActionForm
            key="request"
            action={requestReset}
            submitLabel={<>Recevoir un code <ArrowRight size={16} aria-hidden="true" /></>}
            submitClassName="auth-cta"
            variant="none"
            className="auth-form"
            onResult={(state) => {
              if (state?.ok && state.data) setChallenge(state.data as ResetChallenge);
            }}
          >
            <div className="auth-field">
              <label className="auth-label" htmlFor="reset-email">Adresse e-mail</label>
              <div className="auth-control">
                <Mail size={15} aria-hidden="true" />
                <input
                  id="reset-email"
                  className="auth-input"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="pilote@carsduel.fr"
                  required
                />
              </div>
            </div>
          </ActionForm>
        )}

        {process.env.NODE_ENV !== "production" && challenge?.devOtp && (
          <p className="auth-dev">Mode développement — code : <code>{challenge.devOtp}</code></p>
        )}

        <p className="auth-switch">
          {challenge ? (
            <button type="button" className="auth-back" onClick={() => setChallenge(null)}>
              <ArrowLeft size={14} aria-hidden="true" /> Rien reçu ? Recommencer
            </button>
          ) : (
            <Link href="/auth/login">Retour à la connexion</Link>
          )}
        </p>
      </div>
    </section>
  );
}

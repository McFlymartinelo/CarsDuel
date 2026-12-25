"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { useActionState } from "react";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/ui/Toast";
import { playSound, type SoundName } from "@/lib/sound";
import type { ActionState } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

const noSubscription = () => () => {};

const VARIANTS = {
  none: "",
  primary: "bg-amber-500 text-black hover:bg-amber-400",
  danger: "bg-red-600 text-white hover:bg-red-500",
  ghost: "border border-zinc-600 text-zinc-200 hover:bg-zinc-800",
  outline: "border border-amber-500 text-amber-400 hover:bg-amber-500/10",
  outlineDanger: "border border-red-500/70 text-red-400 hover:bg-red-500/10",
  slotPurple: "border border-purple-500 text-purple-300 hover:bg-purple-500/10 w-full",
} as const;

/** Formulaire générique branché sur une Server Action, avec état d'attente et message de retour. */
export function ActionForm({
  action,
  submitLabel,
  children,
  className = "flex flex-wrap items-end gap-2",
  variant = "primary",
  confirmText,
  onSuccess,
  onResult,
  onPendingChange,
  submitClassName,
  feedback = "inline",
  toastKey,
  toastSuccess,
  successSound,
}: {
  action: Action;
  submitLabel: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  variant?: keyof typeof VARIANTS;
  /** Classes du bouton de soumission ; remplacent le style par défaut. */
  submitClassName?: string;
  /** Texte de confirmation ; `{champ}` est remplacé par la valeur saisie (une fonction ne peut pas venir d'un Server Component). */
  confirmText?: string;
  onSuccess?: () => void;
  /** Reçoit l'état complet, y compris `data` (ex. défi OTP). */
  onResult?: (state: ActionState) => void;
  /** Signale le début et la fin de l'action serveur. */
  onPendingChange?: (pending: boolean) => void;
  /**
   * `toast` affiche le retour dans une notification flottante au lieu d'un
   * message inline. À réserver aux actions sans validation de champ.
   */
  feedback?: "inline" | "toast";
  /** Clé de déduplication du toast (une seule notification par action). */
  toastKey?: string;
  /** Message de succès si l'action n'en renvoie pas. */
  toastSuccess?: string;
  /** Son joué quand l'action aboutit (ex. `coins` si des pièces changent de main). */
  successSound?: SoundName;
}) {
  const { toast } = useToast();
  // Fermeture pilotée depuis la promesse de l'action, pas depuis l'état : après un
  // rafraîchissement RSC, ce formulaire peut être démonté (la carte équipée sort de la
  // liste des alternatives) avant que l'effet sur `state` n'ait pu appeler `onSuccess`.
  const [state, formAction, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    onPendingChange?.(true);
    try {
      const result = await action(prev, formData);
      if (result?.ok && successSound) playSound(successSound);
      if (result?.ok) onSuccess?.();
      onResult?.(result);
      if (feedback === "toast") {
        if (result?.ok) {
          const title = toastSuccess ?? result.message;
          if (title) toast({ tone: "success", title, key: toastKey });
        } else {
          toast({
            tone: "error",
            title: result?.message ?? "L'action n'a pas abouti. Réessayez.",
            key: toastKey,
          });
        }
      }
      return result;
    } catch {
      const failure: ActionState = {
        ok: false,
        message: "Une erreur inattendue est survenue. Réessayez dans un instant.",
      };
      if (feedback === "toast") toast({ tone: "error", title: failure.message ?? "", key: toastKey });
      onResult?.(failure);
      return failure;
    } finally {
      onPendingChange?.(false);
    }
  }, null);
  const formRef = useRef<HTMLFormElement>(null);
  const skipConfirm = useRef(false);
  // Avant l'hydratation, React rejouerait l'envoi sans passer par la confirmation.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  function accept() {
    skipConfirm.current = true;
    setOpen(false);
    formRef.current?.requestSubmit();
    // requestSubmit() est synchrone : si la validation native échoue, aucun submit
    // n'est déclenché et le flag doit être remis à zéro pour redemander la confirmation.
    skipConfirm.current = false;
  }

  return (
    <form
      ref={formRef}
      action={formAction}
      className={className}
      onInvalid={() => {
        skipConfirm.current = false;
      }}
      onSubmit={(e) => {
        if (!confirmText) return;
        if (skipConfirm.current) {
          skipConfirm.current = false;
          return;
        }
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const fields = e.currentTarget.elements;
        setText(confirmText.replace(/\{(\w+)\}/g, (_, name: string) => {
          const field = fields.namedItem(name);
          // Pour une liste, on montre le libellé choisi, pas sa valeur technique.
          return field instanceof HTMLSelectElement ? (field.selectedOptions[0]?.text ?? "") : String(data.get(name) ?? "");
        }));
        setOpen(true);
      }}
    >
      {children}
      <button
        type="submit"
        disabled={pending || (Boolean(confirmText) && !hydrated)}
        className={`${submitClassName ?? "rounded px-3 py-1.5 text-sm font-medium"} ${pending ? "opacity-50" : ""} ${VARIANTS[variant]}`}
      >
        {pending ? "…" : submitLabel}
      </button>
      {feedback === "inline" && state?.message && (
        <p role={state.ok ? undefined : "alert"} className={`w-full text-sm ${state.ok ? "text-emerald-400" : "text-red-400"}`}>
          {state.message}
        </p>
      )}
      {open && (
        <Modal labelledBy="confirm-title" onClose={() => setOpen(false)}>
          <h3 id="confirm-title" className="font-display text-2xl font-bold uppercase">Confirmer</h3>
          <p className="mt-3 text-zinc-200">{text}</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg border border-zinc-600 px-3 text-sm font-medium text-zinc-200 hover:bg-zinc-800">
              Annuler
            </button>
            <button type="button" onClick={accept} className="min-h-12 rounded-lg bg-amber-500 px-3 text-sm font-semibold text-black hover:bg-amber-400">
              Confirmer
            </button>
          </div>
        </Modal>
      )}
    </form>
  );
}

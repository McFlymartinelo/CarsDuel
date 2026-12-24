import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/PageHeader";
import { AccountForms } from "@/components/AccountForms";
import { LegalLinks } from "@/components/LegalLinks";
import { BlockedPlayers } from "@/components/players/PlayerSafety";
import { getBlockedPlayers } from "@/lib/queries";
import { InstallApp } from "@/components/InstallApp";
import { PushSettings } from "@/components/PushSettings";
import { confirmEmail, deleteAccount, updateEmail, updatePassword, updateUsername } from "./actions";

export const metadata = { title: "Profil — CarsDuel" };

export default async function AccountPage() {
  const { user } = await requireUser();
  const blocked = await getBlockedPlayers(user.id);

  return (
    <section className="space-y-4">
      <PageHeader title="Profil" description="Modifiez le pseudo, l'e-mail et le mot de passe." />
      <AccountForms
        username={user.username}
        email={user.email}
        updateUsername={updateUsername}
        updateEmail={updateEmail}
        confirmEmail={confirmEmail}
        updatePassword={updatePassword}
        deleteAccount={deleteAccount}
      />
      <BlockedPlayers players={blocked} />
      <InstallApp />
      <h2 className="pt-2 font-display text-3xl font-bold uppercase">Notifications</h2>
      <p className="text-sm text-zinc-400">
        Recevez les alertes du jeu sur l&apos;écran verrouillé, même application fermée.
      </p>
      <PushSettings />
      <LegalLinks />
    </section>
  );
}

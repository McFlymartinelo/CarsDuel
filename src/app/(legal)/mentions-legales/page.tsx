import { LegalValue } from "@/components/LegalLinks";
import { legalInfo } from "@/lib/site";

export const metadata = { title: "Mentions légales — CarsDuel" };

export default function MentionsPage() {
  const { editor, address, contact, host } = legalInfo();
  return (
    <>
      <h1>Mentions légales</h1>
      <h2>Éditeur du site</h2>
      <p><LegalValue value={editor} /></p>
      {address && <p>{address}</p>}
      <p>Contact : <LegalValue value={contact} /></p>
      <p>Responsable de la publication : <LegalValue value={editor} /></p>
      <h2>Hébergeur</h2>
      <p><LegalValue value={host} /></p>
      <h2>Contenu du jeu</h2>
      <p>
        CarsDuel est un jeu indépendant. Il n’est affilié à aucun constructeur automobile, équipe ou compétition, ni
        soutenu par eux. Les cartes portent des noms de fantaisie.
      </p>
      <h2>Signaler un contenu</h2>
      <p>
        Un pseudo ou un comportement pose problème ? Dans le jeu, utilise « Signaler ou bloquer » depuis ton profil. Tu
        peux aussi écrire à l’adresse de contact en indiquant le pseudo concerné et ce
        que tu as constaté.
      </p>
    </>
  );
}

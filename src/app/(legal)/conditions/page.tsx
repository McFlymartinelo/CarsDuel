import { LegalValue } from "@/components/LegalLinks";
import { legalInfo } from "@/lib/site";

export const metadata = { title: "Conditions d’utilisation — CarsDuel" };

export default function TermsPage() {
  const { contact } = legalInfo();
  return (
    <>
      <h1>Conditions d’utilisation</h1>
      <p>En créant un compte, tu acceptes ces règles.</p>
      <h2>Ton compte</h2>
      <ul>
        <li>Si tu as moins de 15 ans, demande l’accord d’un parent avant de t’inscrire.</li>
        <li>Un seul compte par personne, avec une adresse e-mail qui t’appartient.</li>
        <li>Garde ton mot de passe pour toi : tu es responsable de ce qui est fait avec ton compte.</li>
        <li>Pas de pseudo insultant, haineux, ou qui se fait passer pour quelqu’un d’autre.</li>
      </ul>
      <h2>Jouer loyalement</h2>
      <ul>
        <li>Pas de robot, de script, ni de comptes multiples pour gagner des pièces ou de l’expérience.</li>
        <li>Une faille se signale : elle ne s’exploite pas.</li>
        <li>Pas de harcèlement par les duels, les offres ou les échanges.</li>
      </ul>
      <h2>Pièces, cubes et cartes</h2>
      <p>
        Le jeu est gratuit. Pièces, cubes et cartes n’existent que dans CarsDuel : ils n’ont aucune valeur en argent
        réel, ne sont pas remboursables et ne peuvent pas être vendus en dehors du jeu.
      </p>
      <h2>En cas d’abus</h2>
      <p>
        Selon la gravité, nous pouvons retirer des gains obtenus en trichant, suspendre ou supprimer un compte. Tu peux
        contester une décision en écrivant à <LegalValue value={contact} />.
      </p>
      <h2>Évolution du jeu</h2>
      <p>
        Le jeu peut évoluer, être équilibré, interrompu ou arrêté. Nous faisons au mieux pour éviter les pannes et les
        pertes de données, sans pouvoir garantir qu’il n’y en aura jamais. Rien ici ne limite les droits que la loi
        t’accorde.
      </p>
      <h2>Droit applicable</h2>
      <p>Ces conditions sont soumises au droit français.</p>
    </>
  );
}

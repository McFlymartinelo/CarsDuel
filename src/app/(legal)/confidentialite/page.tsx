import { LegalValue } from "@/components/LegalLinks";
import { legalInfo } from "@/lib/site";

export const metadata = { title: "Politique de confidentialité — CarsDuel" };

export default function PrivacyPage() {
  const { editor, contact, host } = legalInfo();
  return (
    <>
      <h1>Politique de confidentialité</h1>
      <p>
        Responsable du traitement : <LegalValue value={editor} />. Pour toute question ou demande :{" "}
        <LegalValue value={contact} />.
      </p>
      <h2>Ce que nous enregistrons</h2>
      <ul>
        <li><b>Ton compte :</b> pseudo, adresse e-mail et mot de passe. Le mot de passe est stocké sous une forme illisible, même pour nous.</li>
        <li><b>Ta partie :</b> cartes, pièces, duels, ventes, échanges, classements et trophées.</li>
        <li><b>Ta connexion :</b> un identifiant de session et, lors des connexions, inscriptions et envois de code, ton adresse IP et l’e-mail saisi.</li>
        <li><b>La modération :</b> joueurs bloqués, signalements envoyés ou reçus, suspensions et décisions prises.</li>
        <li><b>Les notifications, si tu les actives :</b> l’adresse technique fournie par ton navigateur et son type.</li>
      </ul>
      <h2>Pourquoi</h2>
      <ul>
        <li>Faire fonctionner le jeu et ton compte : exécution des conditions d’utilisation.</li>
        <li>Bloquer les robots, la triche et les tentatives d’intrusion : intérêt légitime.</li>
        <li>Envoyer des notifications : ton consentement, que tu peux retirer dans ton profil.</li>
      </ul>
      <p>Aucune publicité, aucune mesure d’audience, aucune revente de données.</p>
      <h2>Qui peut les voir</h2>
      <p>
        Les autres joueurs voient ton pseudo, ta collection, tes cartes échangeables, tes annonces, tes duels et ton
        classement. Ton e-mail n’est jamais affiché. Nos prestataires techniques interviennent pour l’hébergement
        (<LegalValue value={host} />), l’envoi des e-mails et, si tu les actives, les notifications : dans ce cas,
        l’éditeur de ton navigateur (Google, Mozilla, Microsoft ou Apple) les achemine, parfois hors de l’Union
        européenne.
      </p>
      <p>
        Les administrateurs du jeu peuvent consulter ton pseudo, ton e-mail, tes mouvements de pièces et les signalements
        te concernant. L’auteur d’un signalement n’est jamais révélé au joueur signalé.
      </p>
      <h2>Combien de temps</h2>
      <ul>
        <li>Compte et partie : jusqu’à la suppression du compte.</li>
        <li>Session : 30 jours au plus.</li>
        <li>Signalements classés et journal de modération : un an.</li>
        <li>Codes reçus par e-mail : valables 10 minutes, puis effacés régulièrement.</li>
        <li>Tentatives de connexion et adresses IP : effacées régulièrement une fois passées 24 heures.</li>
      </ul>
      <h2>Cookies</h2>
      <p>
        Un cookie te garde connecté et un autre retient ton affichage préféré. Ils sont nécessaires au jeu : il n’y a
        donc pas de bandeau de consentement.
      </p>
      <h2>Tes droits</h2>
      <p>
        Tu peux corriger ton pseudo et ton e-mail, ou supprimer ton compte, directement dans ton profil. Pour obtenir
        une copie de tes données, t’opposer à un traitement ou le limiter, écris à l’adresse de contact. Tu peux aussi
        saisir la CNIL sur cnil.fr.
      </p>
    </>
  );
}

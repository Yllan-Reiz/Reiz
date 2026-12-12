import type { LegalDoc, LegalCtx } from './types';

// Textes légaux en français : la version qui fait foi. Ils reprennent ceux des pages web (cgu.html,
// confidentialite.html) : si tu modifies l'un, modifie l'autre, puis les traductions (en.ts, es.ts, he.ts).
export const legalFr = ({ withContacts, email }: LegalCtx): LegalDoc[] => [
  {
    id: 'cgu',
    title: "Conditions d'utilisation",
    updated: '3 octobre 2026',
    sections: [
      { h: '1. Objet', p: ["Reiz est une application mobile de suivi d'objectifs personnels et de partage de progression au sein d'un cercle d'amis, éditée par Yllan Karsenty. En créant un compte, tu acceptes les présentes conditions."] },
      { h: '2. Compte', list: [
        "Tu dois avoir au moins 15 ans (ou l'accord d'un parent ou tuteur).",
        "Tu es responsable de la confidentialité de ton mot de passe et de l'activité de ton compte.",
        'Une personne = un compte. Les informations fournies doivent être exactes.',
      ] },
      { h: '3. Ton contenu', p: ["Tu restes propriétaire de ce que tu publies (photos, vidéos, textes, objectifs). Tu nous accordes uniquement la licence technique nécessaire pour l'héberger et l'afficher aux personnes autorisées par tes réglages de visibilité. La suppression de ton contenu ou de ton compte met fin à cette licence."] },
      { h: '4. Comportements interdits', list: [
        "Publier du contenu illégal, haineux, violent, sexuellement explicite, ou portant atteinte aux droits d'autrui.",
        "Harceler, usurper une identité, ou collecter les données d'autres utilisateurs.",
        "Perturber le fonctionnement du service (spam, accès non autorisé, ingénierie inverse).",
      ] },
      { h: '5. Modération', p: [`Chaque publication et chaque commentaire peut être signalé, et chaque utilisateur peut être bloqué depuis l'app. Les signalements sont examinés et peuvent entraîner le retrait du contenu ou la suspension du compte concerné. Pour un problème urgent : ${email}.`] },
      { h: '6. Suppression du compte', p: ['Tu peux supprimer ton compte à tout moment depuis Réglages, puis « Supprimer mon compte ». Cette action est immédiate et irréversible.'] },
      { h: '7. Responsabilité', p: ["Reiz est fourni « en l'état », en phase de lancement. Nous faisons de notre mieux pour assurer la disponibilité du service mais ne garantissons pas l'absence d'interruptions ou d'erreurs. Reiz est un outil de motivation : il ne fournit aucun conseil médical, sportif ou financier. Écoute ton corps et entraîne-toi dans des conditions sûres."] },
      { h: '8. Données personnelles', p: ['Le traitement de tes données est décrit dans la Politique de confidentialité.'] },
      { h: '9. Droit applicable', p: ["Les présentes conditions sont régies par le droit français. Tout litige relèvera des tribunaux compétents français, après recherche d'une solution amiable."] },
    ],
  },
  {
    id: 'privacy',
    title: 'Politique de confidentialité',
    updated: '11 décembre 2026',
    sections: [
      { h: '1. Qui sommes-nous ?', p: [`Reiz est une application mobile éditée par Yllan Karsenty (« nous »). Elle permet de suivre ses objectifs personnels et de partager sa progression avec un cercle d'amis. Pour toute question relative à tes données : ${email}.`] },
      { h: '2. Données que nous collectons', list: [
        'Données de compte : adresse email, prénom, nom d\'utilisateur, mot de passe (chiffré, jamais lisible par nous). Si tu te connectes avec Apple ou Google, nous recevons ton email et ton prénom depuis ce service.',
        'Contenu que tu publies : objectifs, progression, photos, vidéos (avec leur son), légendes, commentaires, réactions, photo de profil, bio, tags de profil et sport choisi.',
        "Données sociales : liste d'amis, cercle proche, demandes d'amitié, blocages, signalements.",
        "Données techniques : jeton de notification push de ton appareil (si tu acceptes les notifications), journaux techniques de sécurité.",
        "Lieux d'entraînement (facultatif) : si tu actives la détection d'arrivée, ta position est lue sur ton téléphone pour savoir quand tu arrives à un lieu que tu as choisi (ta salle, ton stade). Les coordonnées de ces lieux restent sur ton téléphone et ne sont jamais envoyées à nos serveurs. Seul l'événement « arrivé à <nom du lieu> », avec l'heure, est enregistré, et visible par ton cercle proche.",
        "Heure et jours de ton rendez-vous : à partir de l'heure de tes séances déjà publiées, Reiz calcule l'heure et les jours où tu t'entraînes d'habitude, pour t'envoyer ton rappel à ce moment-là. Si tu choisis un moment (le matin, le midi, le soir), nous le gardons. Tu peux le changer dans Réglages, « Ton rendez-vous ».",
        "Ta salle (facultatif, iPhone) : si tu touches « Retenir ma salle », ta position est lue sur ton téléphone pour retenir cet endroit, puis pour savoir quand tu y arrives et quand tu en repars. Ses coordonnées restent sur ton téléphone et ne sont jamais envoyées à nos serveurs. Nos serveurs reçoivent seulement « arrivé » ou « reparti », avec l'heure, pour décaler ton rappel du jour. Personne d'autre n'en est prévenu. Tu peux oublier ta salle à tout moment : Réglages, « Ton rendez-vous ».",
        "Lien d'invitation : quand tu ouvres le lien d'invitation d'un ami, nous gardons une empreinte à sens unique du réseau d'où vient la visite (jamais l'adresse elle-même), pendant 48 heures au plus. Elle sert uniquement à te relier à cet ami si tu installes l'application juste après.",
        "Lien de groupe : un club, une association ou une promo peut avoir son propre lien Reiz. Si tu t'inscris avec ce lien, ou si tu le touches alors que tu as déjà l'application, tu rejoins le groupe : tu deviens ami avec chacun de ses membres, et ceux qui le rejoignent ensuite deviennent tes amis (sauf les personnes que tu as bloquées ou dont tu as refusé la demande). Nous gardons le groupe rejoint et la date. Tu peux retirer ou bloquer n'importe lequel de ces amis à tout moment, et ton appartenance au groupe est effacée avec ton compte. Si ton groupe participe à un défi entre groupes, le classement montre aux membres du défi le nom de chaque groupe, son nombre de membres et son nombre de séances, jamais le détail par personne ni aucune photo ; les séances d'un objectif « Privé » ne comptent pas.",
        "Mesure du parcours d'inscription : l'application note les étapes franchies (écran du prénom affiché, objectif créé, invitation envoyée, première séance), pour savoir où l'inscription bloque. Avant la création du compte, ces étapes sont rattachées à un identifiant tiré au hasard sur ton téléphone, qui ne dit rien de toi. Elle note aussi d'où part une demande d'ami (recherche, suggestion, profil, contacts), le nombre de résultats d'une recherche d'amis, sans le texte que tu as tapé, et, si tu ouvres « Retrouver mes contacts », combien de contacts ont été lus et combien sont déjà sur Reiz, sans aucun nom ni adresse.",
        ...(withContacts ? ["Contacts (facultatif) : si tu touches « Retrouver mes contacts », ton téléphone te demande l'accès à ton carnet d'adresses. Les noms, e-mails et numéros restent sur ton téléphone. Pour te dire lesquels de tes contacts sont déjà sur Reiz, l'application calcule l'empreinte de chaque adresse e-mail (une version chiffrée à sens unique, SHA-256) et envoie seulement ces empreintes à nos serveurs. Ils les comparent à celles des comptes Reiz et répondent avec les comptes qui correspondent (prénom, nom d'utilisateur, photo de profil), sans conserver ces empreintes. Les numéros servent uniquement à ouvrir Messages avec un texte d'invitation déjà écrit : rien n'est envoyé sans ton tap sur « Envoyer »."] : []),
      ], p: [withContacts
        ? "Nous ne collectons aucune donnée publicitaire et aucune position en dehors des fonctions « Lieux d'entraînement » et « Ta salle », et nous ne conservons jamais ton carnet d'adresses. Nous ne vendons aucune donnée."
        : 'Nous ne collectons ni contacts, ni données publicitaires, et aucune position en dehors des fonctions facultatives ci-dessus. Nous ne vendons aucune donnée.'] },
      { h: '3. Pourquoi (bases légales)', list: [
        'Fournir le service (exécution du contrat) : compte, fil, amis, publication.',
        'Notifications push (consentement) : tu peux les refuser ou les désactiver à tout moment dans les réglages de ton téléphone.',
        'Sécurité et modération (intérêt légitime) : traitement des signalements, prévention des abus.',
        'Localisation et alerte à ton cercle proche (consentement) : tu actives la fonction toi-même, après une explication. Tu peux la couper à tout moment dans Réglages, « Prévenir mon cercle proche », ou dans les réglages de localisation de ton iPhone.',
        "Ta salle (consentement) : tu la retiens toi-même, après une explication, et ton iPhone te demande l'accès à ta position. Tu peux l'oublier à tout moment dans Réglages, « Ton rendez-vous », ou couper la position dans les réglages de ton iPhone.",
        ...(withContacts ? ["Retrouver tes contacts (consentement) : tu lances la fonction toi-même, et l'accès au carnet d'adresses est demandé par ton téléphone à ce moment-là. Tu peux le retirer à tout moment dans les réglages de ton iPhone, rubrique Reiz, Contacts."] : []),
      ] },
      { h: '4. Où sont stockées tes données ?', p: ["Tes données sont hébergées par Supabase sur des serveurs situés dans l'Union européenne (Stockholm, Suède). Supabase agit comme sous-traitant au sens du RGPD. Si tu acceptes les notifications, leur envoi passe par le service de notifications d'Expo puis par Apple ou Google, qui reçoivent le jeton de ton appareil et le texte de la notification."] },
      { h: '5. Qui voit ton contenu ?', p: ["Ta progression est visible selon la visibilité que tu choisis pour chaque objectif : Mon cercle (tes amis), Cercle proche (les amis que tu as choisis) ou Moi seul. Ton prénom, ton nom d'utilisateur, ta photo de profil, ta bio et ton sport sont visibles des utilisateurs connectés (recherche d'amis). Ta dernière séance d'un objectif Mon cercle peut aussi apparaître floutée chez les membres qui ne sont pas encore tes amis, avec ton prénom, ton nom d'utilisateur, ta photo de profil et l'heure de la séance. Ils ne reçoivent jamais ta photo ni ta vidéo, seulement une empreinte floue de quelques couleurs. À défaut d'empreinte, c'est une empreinte floue de ta photo de profil qui s'affiche. Un membre qui a un ami en commun avec toi voit aussi le prénom de cet ami. Le Cercle proche et Moi seul n'y apparaissent jamais. Tu peux couper cet affichage : Réglages, Confidentialité, « Apparaître aux nouveaux ». Ton sport et tes tags de profil permettent aussi aux gens qui font le même sport de te trouver ; tu peux retirer ton sport depuis ton profil. Les alertes « je suis à la salle » ne sont visibles que par ton cercle proche. Si tu partages un visuel de ta progression sur Instagram, c'est toi qui décides de le publier : Reiz ne publie jamais rien à ta place. Pendant les 14 jours qui suivent ton inscription, quand tu deviens ami avec quelqu'un, les amis de cette personne qui ne te connaissent pas encore peuvent recevoir une notification disant que tu viens d'arriver sur Reiz, avec ton prénom, ta photo de profil et le prénom de votre ami commun. Elle n'est jamais envoyée à un utilisateur bloqué, et tu peux la couper : Réglages, Confidentialité, « Me proposer aux autres membres »." + (withContacts ? " Si quelqu'un a ton adresse e-mail dans ses contacts et utilise « Retrouver mes contacts », il peut voir que tu es sur Reiz, avec ton prénom, ton nom d'utilisateur et ta photo de profil. Les utilisateurs bloqués, dans un sens comme dans l'autre, n'apparaissent pas dans ces résultats, et un compte créé avec « Masquer mon e-mail » d'Apple ne peut pas être retrouvé de cette façon. Tu peux aussi refuser d'être trouvé de cette façon : Réglages, Confidentialité, « Me proposer aux autres membres »." : '')] },
      { h: '6. Combien de temps ?', p: ["Tes données sont conservées tant que ton compte existe. La suppression de ton compte (Réglages, puis « Supprimer mon compte ») efface immédiatement et définitivement ton compte, tes publications, tes photos, tes vidéos, tes objectifs et tes liens d'amitié." + (withContacts ? " Les empreintes d'e-mails envoyées pour retrouver tes contacts ne sont pas conservées." : '')] },
      { h: '7. Tes droits (RGPD)', p: [`Tu disposes des droits d'accès, de rectification, d'effacement, de portabilité, de limitation et d'opposition. Tu peux les exercer directement dans l'app (modification du profil, « Exporter mes données », suppression du compte) ou en écrivant à ${email}. Tu peux aussi saisir la CNIL (cnil.fr).`] },
      { h: '8. Mineurs', p: ["Reiz est réservé aux personnes de 15 ans et plus. Si tu as moins de 15 ans, l'accord d'un parent ou tuteur est requis."] },
      { h: '9. Modifications', p: ["Cette politique peut évoluer. La date en haut de page indique la dernière version ; en cas de changement important, nous t'en informerons dans l'app."] },
    ],
  },
  {
    id: 'rules',
    title: 'Règles de la communauté',
    updated: '3 octobre 2026',
    intro: "Reiz repose sur la confiance : ton cercle te regarde, et tu regardes le sien. Pour que ça reste un endroit qui donne envie de se dépasser, voici ce qu'on attend de chacun.",
    sections: [
      { h: 'Ce qu\'on encourage', list: [
        'Poster des preuves réelles de ta progression, même petites.',
        'Encourager les autres : une réaction ou un commentaire sincère fait la différence.',
        "Respecter le rythme de chacun : on compare les efforts, pas les performances.",
      ] },
      { h: "Ce qui n'est pas accepté", list: [
        'Moqueries, harcèlement, pression ou body shaming.',
        'Contenu sexuel, violent, haineux ou discriminatoire.',
        "Faux contenus, usurpation d'identité, spam.",
        'Défis ou conseils dangereux pour la santé (privation, dopage, surentraînement).',
        "Publier la photo ou la vidéo d'une personne sans son accord.",
      ] },
      { h: 'Si quelque chose ne va pas', list: [
        "Signale une publication ou un commentaire avec le menu « … » ou par appui long.",
        "Bloque un utilisateur depuis son profil : il ne verra plus tes publications ni toi les siennes.",
        `Pour un problème urgent, écris-nous : ${email}.`,
      ], p: ["Les signalements sont examinés. Selon la gravité, nous pouvons retirer un contenu ou suspendre un compte."] },
      { h: 'Ta sécurité', p: ["Reiz ne remplace ni un coach, ni un médecin. Si tu ressens une douleur ou un malaise, arrête-toi. Ne partage jamais ton adresse ni tes informations personnelles dans un commentaire."] },
    ],
  },
];

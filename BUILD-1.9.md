# Build 1.9.0 : widgets, badge Pionnier et onglet Cercle

## Pourquoi un build

Les widgets d'écran d'accueil ne peuvent pas partir par `eas update`. Ils vivent dans l'extension native et ont besoin
du groupe d'apps `group.com.yllan.reiz` pour que l'appli leur passe ses données.

## Contenu natif

Quatre widgets dans la DA de Reiz, tous dans l'extension LiveActivity :
- Ta flamme : petit, moyen, et deux formats d'écran verrouillé ;
- Ta semaine : petit et moyen ;
- Ton cercle : petit et moyen ;
- Rendez-vous : petit et écran verrouillé.

Module local `modules/reiz-widget`, police Inter et logo dans l'extension.

runtimeVersion reste 1.2.0 : le code JS appelle le module de façon facultative, sans effet sur les builds précédents.

## Étapes

1. Commit 7bd81d9. Version 1.8.0 passée à 1.9.0.
2. Build 24 ÉCHOUÉ : les profils Apple n'avaient pas les App Groups. Un `eas build --non-interactive` ne synchronise
   pas les capacités. Build 26 relancé par Yllan dans le terminal, connecté à Apple, avec de nouveaux profils générés.
   FINI et envoyé à App Store Connect le 17/12/2026 vers 18 h 45.
3. App Store Connect :
   - créer la version 1.9.0 ;
   - rattacher le build 26 ;
   - coller les nouveautés ci-dessous dans les cinq langues ;
   - régler la publication sur « manuellement » ;
   - c'est Yllan qui clique « Ajouter pour vérification ».
4. 17/12/2026 au soir : le build 26 ne contenait ni les widgets cliquables, ni le badge Pionnier, ni l'onglet Cercle.
   NE PAS le soumettre. Réunion des branches (commit cff119f, branche essai/onglet-cercle), onglet Cercle ouvert à
   tous sur iPhone (FEATURES.circleTab), widget « Ton cercle » vers l'onglet Cercle, puis nouveau build : c'est lui
   qu'il faut rattacher à la version 1.9.0.

5. 17/12/2026 vers 22 h 50 : build 28 lancé (2b00614b) avec le classement aux points et les commentaires gardés
   en mémoire (commit 6ffbbf6). C'est LUI qu'il faut rattacher à la version 1.9.0, ni la 26 ni la 27.

## Nouveautés pour l'App Store

Cinq langues : français (principale), anglais (États-Unis), espagnol (Espagne), espagnol (Mexique) et hébreu.

Français :

Reiz arrive sur ton écran d'accueil.

Quatre widgets : ta flamme, ta semaine jour par jour, qui de ton cercle a posté aujourd'hui, et ton prochain rendez-vous.
Appuie longuement sur ton écran d'accueil, touche « + » et cherche Reiz.
Nouvel onglet Cercle : un classement aux points de la semaine. Ton objectif compte le plus, et tu gagnes des bonus en finissant le premier, en postant à ton heure et avant les autres.
Relance un ami avec une phrase à toi, il la reçoit en notification.
Les profils de tes amis s'ouvrent tout de suite.
Partage le profil d'un ami avec sa carte et son QR code.
Range un post dans tes archives sans le supprimer.
Mets un ami en sourdine, choisis tes notifications par famille ou mets-les en pause.
Change ton @pseudo une fois par mois.

Anglais :

Reiz is on your Home Screen.

Four widgets: your flame, your week day by day, who in your circle posted today, and your next workout time.
Touch and hold your Home Screen, tap "+" and search for Reiz.
New Circle tab: a weekly points ranking. Your goal counts most, and you earn bonuses for finishing first, posting at your usual time and before the others.
Nudge a friend with your own words, they get it as a notification.
Your friends' profiles open instantly.
Share a friend's profile with their card and QR code.
Archive a post without deleting it.
Mute a friend, pick your notifications by type, or pause them.
Change your @username once a month.

Espagnol :

Reiz llega a tu pantalla de inicio.

Cuatro widgets: tu llama, tu semana día a día, quién de tu círculo ha publicado hoy y tu próxima cita.
Mantén pulsada la pantalla de inicio, toca « + » y busca Reiz.
Nueva pestaña Círculo: una clasificación por puntos de la semana. Tu objetivo es lo que más cuenta, y ganas extras por terminar primero, publicar a tu hora y antes que los demás.
Dale un empujón a un amigo con tu propia frase, le llega como notificación.
Los perfiles de tus amigos se abren al instante.
Comparte el perfil de un amigo con su tarjeta y su código QR.
Archiva una publicación sin borrarla.
Silencia a un amigo, elige tus notificaciones por tipo o ponlas en pausa.
Cambia tu @usuario una vez al mes.

Espagnol (Mexique) :

Reiz llega a tu pantalla de inicio.

Cuatro widgets: tu llama, tu semana día a día, quién de tu círculo publicó hoy y tu próxima cita.
Mantén presionada la pantalla de inicio, toca « + » y busca Reiz.
Nueva pestaña Círculo: una clasificación por puntos de la semana. Tu objetivo es lo que más cuenta, y ganas extras por terminar primero, publicar a tu hora y antes que los demás.
Dale un empujón a un amigo con tu propia frase, le llega como notificación.
Los perfiles de tus amigos se abren al instante.
Comparte el perfil de un amigo con su tarjeta y su código QR.
Archiva una publicación sin borrarla.
Silencia a un amigo, elige tus notificaciones por tipo o ponlas en pausa.
Cambia tu @usuario una vez al mes.

Hébreu :

Reiz מגיעה למסך הבית שלכם.

ארבעה ווידג'טים: הלהבה שלכם, השבוע שלכם יום אחרי יום, מי מהמעגל שלכם פרסם היום, והאימון הבא שלכם.
לחצו לחיצה ארוכה על מסך הבית, הקישו על « + » וחפשו את Reiz.
לשונית חדשה, המעגל: דירוג שבועי לפי נקודות. המטרה שלכם שווה הכי הרבה, ותקבלו בונוסים על סיום ראשון, פרסום בשעה הקבועה שלכם ולפני כולם.
דרבנו חבר עם משפט משלכם, והוא יקבל אותו בהתראה.
הפרופילים של החברים שלכם נפתחים מיד.
שתפו את הפרופיל של חבר עם הכרטיס וקוד ה-QR שלו.
העבירו פוסט לארכיון בלי למחוק אותו.
השתיקו חבר, בחרו התראות לפי סוג או השהו אותן.
שנו את ה-@שם שלכם פעם בחודש.

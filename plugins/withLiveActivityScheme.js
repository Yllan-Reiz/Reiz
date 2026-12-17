// Carte d'Activité en direct (extension « LiveActivity » créée par expo-live-activity) : deux retouches.
//   1. Le dessin : plugins/live-activity/LiveActivityWidget.swift remplace celui de la bibliothèque (maquette de Yllan,
//      jauge qui change de couleur avec le temps restant).
//   2. Le lien : la bibliothèque préfixe le lien avec le schéma qu'elle cherche dans l'Info.plist de l'extension, où il
//      n'est pas, donc aucun lien n'était posé (vérifié dans le simulateur, « WidgetURLPreferenceKey has no url »).
//      plugins/live-activity/View+applyWidgetURL.swift pose reiz://... directement, et on ajoute quand même le schéma
//      à l'Info.plist de l'extension.
//   3. Le widget de la flamme (17/12/2026) : LiveActivityWidgetBundle.swift (remplacé) le déclare à côté de la carte,
//      ses 7 images (plugins/widget-flamme) vont dans les images de l'extension, et l'extension rejoint le groupe
//      d'apps group.com.yllan.reiz, où l'appli dépose la flamme (modules/reiz-widget). Côté EAS : withFlammeWidget.js.
const { withXcodeProject, withInfoPlist } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');
const plist = require('@expo/plist').default;

const OWN_FILES = ['LiveActivityWidget.swift', 'View+applyWidgetURL.swift', 'LiveActivityWidgetBundle.swift'];
const GROUP = 'group.com.yllan.reiz';

module.exports = function withLiveActivityScheme(config) {
  // Même étape que la copie des fichiers de l'extension par expo-live-activity (projet Xcode). Placé AVANT
  // elle dans app.json, ce plugin passe APRÈS elle : les fichiers existent déjà, on les remplace.
  config = withXcodeProject(config, (cfg) => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, 'LiveActivity');
    const file = path.join(dir, 'Info.plist');
    if (!fs.existsSync(file)) return cfg;
    const data = plist.parse(fs.readFileSync(file, 'utf8'));
    const scheme = typeof cfg.scheme === 'string' ? cfg.scheme : 'reiz';
    const types = data.CFBundleURLTypes || [];
    if (!types.some(t => (t.CFBundleURLSchemes || []).includes(scheme))) {
      data.CFBundleURLTypes = [...types, { CFBundleURLSchemes: [scheme] }];
      fs.writeFileSync(file, plist.build(data));
    }
    for (const name of OWN_FILES) {
      const target = path.join(dir, name);
      if (fs.existsSync(target)) fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'plugins', 'live-activity', name), target);
    }
    // Les flammes du widget : une image par palier (flamme_0 à flamme_6).
    const assets = path.join(dir, 'Assets.xcassets');
    for (let i = 0; i <= 6; i++) {
      const set = path.join(assets, `flamme_${i}.imageset`);
      fs.mkdirSync(set, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'plugins', 'widget-flamme', `flamme-${i}.png`), path.join(set, `flamme-${i}.png`));
      fs.writeFileSync(path.join(set, 'Contents.json'), JSON.stringify({
        images: [{ idiom: 'universal', filename: `flamme-${i}.png` }],
        info: { author: 'xcode', version: 1 },
      }, null, 2));
    }
    // La DA de l'appli dans les widgets : le logo « Reiz. » de l'en-tête et la police Inter (rangée en fichiers de
    // données dans les images, inscrite par le widget au premier usage : pas de fichier à ajouter au projet Xcode).
    const mot = path.join(assets, 'reiz_mot.imageset');
    fs.mkdirSync(mot, { recursive: true });
    fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'plugins', 'widget-flamme', 'reiz-mot.png'), path.join(mot, 'reiz-mot.png'));
    fs.writeFileSync(path.join(mot, 'Contents.json'), JSON.stringify({
      images: [{ idiom: 'universal', filename: 'reiz-mot.png' }],
      info: { author: 'xcode', version: 1 },
    }, null, 2));
    for (const font of ['Inter_600SemiBold', 'Inter_700Bold', 'Inter_800ExtraBold', 'Inter_900Black']) {
      const set = path.join(assets, `${font}.dataset`);
      fs.mkdirSync(set, { recursive: true });
      fs.copyFileSync(path.join(cfg.modRequest.projectRoot, 'plugins', 'widget-flamme', 'polices', `${font}.ttf`), path.join(set, `${font}.ttf`));
      fs.writeFileSync(path.join(set, 'Contents.json'), JSON.stringify({
        data: [{ idiom: 'universal', filename: `${font}.ttf` }],
        info: { author: 'xcode', version: 1 },
      }, null, 2));
    }
    return cfg;
  });
  // Le groupe d'apps de l'extension. expo-live-activity écrit un fichier de droits VIDE pendant l'étape Info.plist,
  // qui passe après l'étape du projet Xcode : on réécrit donc le groupe dans cette même étape. Placé avant
  // expo-live-activity dans app.json, ce plugin passe après lui (essai de prebuild du 17/12/2026).
  return withInfoPlist(config, (cfg) => {
    const ent = path.join(cfg.modRequest.platformProjectRoot, 'LiveActivity', 'LiveActivity.entitlements');
    const entData = fs.existsSync(ent) ? plist.parse(fs.readFileSync(ent, 'utf8')) : {};
    const groups = entData['com.apple.security.application-groups'] || [];
    if (!groups.includes(GROUP)) entData['com.apple.security.application-groups'] = [...groups, GROUP];
    fs.mkdirSync(path.dirname(ent), { recursive: true });
    fs.writeFileSync(ent, plist.build(entData));
    return cfg;
  });
};

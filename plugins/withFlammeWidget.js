// Le widget de la flamme (17/12/2026) : l'appli et son extension partagent le groupe d'apps group.com.yllan.reiz
// (l'appli y dépose la flamme, le widget la lit). Ce plugin le déclare des deux côtés pour qu'EAS l'inscrive chez
// Apple et le mette dans les profils de signature. Placé APRÈS expo-live-activity dans app.json : l'entrée de
// l'extension existe déjà. Les fichiers du widget eux-mêmes : plugins/withLiveActivityScheme.js.
const GROUP = 'group.com.yllan.reiz';
const KEY = 'com.apple.security.application-groups';

const add = (ent = {}) => ({ ...ent, [KEY]: [...new Set([...(ent[KEY] || []), GROUP])] });

module.exports = function withFlammeWidget(config) {
  config.ios = { ...config.ios, entitlements: add(config.ios?.entitlements) };
  const exts = config.extra?.eas?.build?.experimental?.ios?.appExtensions;
  (exts || []).forEach((e) => { if (e.targetName === 'LiveActivity') e.entitlements = add(e.entitlements); });
  return config;
};

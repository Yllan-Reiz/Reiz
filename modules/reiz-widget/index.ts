import { requireOptionalNativeModule } from 'expo';

// Module natif local (modules/reiz-widget), arrivé avec le widget de la flamme (17/12/2026). Absent des builds
// plus anciens : tout devient sans effet.
const Native = requireOptionalNativeModule<{
  setFlame(count: number, lastDay: string): Promise<boolean>;
  setJSON(key: string, json: string): Promise<boolean>;
  saveAvatars(avatars: Record<string, string>): Promise<number>;
  clear(): Promise<void>;
}>('ReizWidget');

export const widgetAvailable = () => !!Native;
export const setWidgetFlame = (count: number, lastDay: string) => Native?.setFlame(count, lastDay).catch(() => false) ?? Promise.resolve(false);
export const clearWidgetFlame = () => Native?.clear().catch(() => {}) ?? Promise.resolve();

/** Données d'un widget (semaine, cercle, rdv), en JSON sous « widget.<nom> ». */
export const setWidgetData = (name: 'semaine' | 'cercle' | 'rdv', data: unknown) =>
  Native?.setJSON(`widget.${name}`, JSON.stringify(data)).catch(() => false) ?? Promise.resolve(false);
/** Photos du cercle pour le widget : { id: url }. */
export const saveWidgetAvatars = (avatars: Record<string, string>) =>
  Native?.saveAvatars(avatars).catch(() => 0) ?? Promise.resolve(0);

/** « 2026-12-17 », à l'heure du téléphone. */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

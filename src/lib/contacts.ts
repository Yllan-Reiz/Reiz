import { Linking, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { supabase } from './supabase';
import { signAvatars } from './storage';
import { sha256Hex } from './sha256';
import { APP_STORE_URL } from '../constants';
import { currentInviteLink } from './invites';
import { t } from '../i18n';

// Tes contacts : retrouver ceux qui sont déjà sur Reiz, et inviter les autres.
//
// CONFIDENTIALITÉ : les contacts ne sont jamais envoyés ni enregistrés. L'app calcule l'EMPREINTE (SHA-256)
// des adresses e-mail, envoie seulement ces empreintes à la fonction `match_contacts` de la base, qui répond
// avec les comptes Reiz correspondants, puis oublie tout. Les noms, numéros et e-mails restent sur le téléphone.
//
// `expo-contacts` est un module natif livré avec la version 1.1.0 : on le charge à la demande. Dans un build
// plus ancien il n'existe pas, `contactsAvailable()` renvoie false et toute la fonction reste cachée.

// PIÈGE (cause du plantage du 21/10/2026 sur le build 10) : un `require` d'un module dont la partie native
// n'existe pas dans le binaire LÈVE UNE ERREUR FATALE chez Metro (`ErrorUtils.reportFatalError`), même entouré
// d'un try/catch, dès qu'il est appelé en dehors du chargement d'un module. Il faut donc vérifier que le module
// natif existe AVANT de charger `expo-contacts`. `requireOptionalNativeModule` renvoie null sans rien lever.
let cached: any | null | undefined;
function native(): any | null {
  if (cached !== undefined) return cached;
  try {
    cached = requireOptionalNativeModule(NATIVE_NAME) ? require('expo-contacts') : null;
  } catch {
    cached = null;
  }
  return cached;
}
const NATIVE_NAME = 'ExpoContacts';

export const contactsAvailable = () => { const m = native(); return !!m && typeof m.getContactsAsync === 'function'; };

export type DeviceContact = { id: string; name: string; emails: string[]; phones: string[] };
export type LoadResult = { status: 'ok'; contacts: DeviceContact[] } | { status: 'denied' } | { status: 'unavailable' };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** true si l'autorisation des contacts est DÉJÀ donnée (ne déclenche jamais la demande du système). */
export async function contactsGranted(): Promise<boolean> {
  const C = native();
  if (!C) return false;
  try { return (await C.getPermissionsAsync()).status === 'granted'; } catch { return false; }
}

/** Demande l'autorisation puis lit le carnet d'adresses (noms, e-mails, numéros), classé par nom. */
export async function loadDeviceContacts(): Promise<LoadResult> {
  const C = native();
  if (!C) return { status: 'unavailable' };
  const perm = await C.requestPermissionsAsync();
  if (perm.status !== 'granted') return { status: 'denied' };

  const contacts: DeviceContact[] = [];
  for (let page = 0; page < 20; page++) {
    const res = await C.getContactsAsync({ fields: [C.Fields.Name, C.Fields.Emails, C.Fields.PhoneNumbers], pageSize: 500, pageOffset: page * 500 });
    (res.data || []).forEach((c: any) => {
      const name = (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim();
      const emails = [...new Set<string>((c.emails || []).map((e: any) => String(e.email || '').trim().toLowerCase()).filter((e: string) => EMAIL.test(e)))];
      const phones = [...new Set<string>((c.phoneNumbers || []).map((p: any) => String(p.number || '').trim()).filter(Boolean))];
      if (name && (emails.length > 0 || phones.length > 0)) contacts.push({ id: String(c.id), name, emails, phones });
    });
    if (!res.hasNextPage) break;
  }
  contacts.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { status: 'ok', contacts };
}

export type Matched = { id: string; full_name: string; username: string; avatar_url: string | null; email_hash: string };

/** Les comptes Reiz qui correspondent aux e-mails de tes contacts. null = la fonction n'existe pas encore côté base. */
export async function matchContacts(contacts: DeviceContact[]): Promise<Matched[] | null> {
  const hashes = [...new Set(contacts.flatMap(c => c.emails).map(sha256Hex))];
  if (hashes.length === 0) return [];
  const found: Matched[] = [];
  for (let i = 0; i < hashes.length; i += 500) {
    const { data, error } = await supabase.rpc('match_contacts', { p_hashes: hashes.slice(i, i + 500) });
    if (error) return null;
    found.push(...((data || []) as Matched[]));
  }
  const signed = await signAvatars(found.map(f => f.avatar_url));
  return found.map(f => ({ ...f, avatar_url: f.avatar_url ? signed[f.avatar_url] ?? null : null }));
}

export const inviteText = (username?: string | null) =>
  `${t('invite.text')}${username ? t('invite.addMe', { username }) : ''}\n${currentInviteLink() ?? APP_STORE_URL}`;

/** Ouvre Messages avec le numéro et le texte d'invitation déjà remplis (rien n'est envoyé sans ton tap sur « Envoyer »). */
export function inviteBySms(phone: string, username?: string | null) {
  const body = encodeURIComponent(inviteText(username));
  return Linking.openURL(`sms:${phone.replace(/\s/g, '')}${Platform.OS === 'ios' ? '&' : '?'}body=${body}`);
}

/** Même chose par e-mail, pour un contact qui n'a pas de numéro. */
export function inviteByEmail(email: string, username?: string | null) {
  return Linking.openURL(`mailto:${email}?subject=${encodeURIComponent(t('invite.emailSubject'))}&body=${encodeURIComponent(inviteText(username))}`);
}

// Suggestions de l'onglet Amis : le carnet n'est relu (et les e-mails recalculés) qu'au plus
// toutes les 15 minutes. Avant, chaque retour sur l'onglet relisait tout le carnet, ce qui
// pouvait figer l'écran un instant avec beaucoup de contacts.
const CONTACTS_TTL = 15 * 60 * 1000;
let contactsMemo: { at: number; matched: Matched[] } | null = null;
let contactsPending: Promise<Matched[]> | null = null;

/** Tes contacts déjà sur Reiz, sans jamais demander l'autorisation (vide si elle n'est pas donnée). */
export function contactsOnReiz(): Promise<Matched[]> {
  if (contactsMemo && Date.now() - contactsMemo.at < CONTACTS_TTL) return Promise.resolve(contactsMemo.matched);
  if (contactsPending) return contactsPending;
  contactsPending = (async () => {
    if (!contactsAvailable() || !(await contactsGranted())) return [];
    const res = await loadDeviceContacts().catch(() => null);
    if (res?.status !== 'ok') return [];
    const matched = await matchContacts(res.contacts).catch(() => null);
    if (matched) contactsMemo = { at: Date.now(), matched };
    return matched || [];
  })().finally(() => { contactsPending = null; });
  return contactsPending;
}

/** À la déconnexion, ou après avoir ajouté quelqu'un depuis l'écran des contacts. */
export function forgetContactsOnReiz() { contactsMemo = null; }

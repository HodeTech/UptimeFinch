import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';

export const displayCookie = '__Host-uf-display';
export const zones = ['Europe/Istanbul', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'UTC'];
export const isLanguage = (value: string) => value === 'auto' || value === 'tr' || value === 'en';

export function preference(c: Context) {
  const [language, zone, extra] = (getCookie(c, displayCookie) ?? '').split('|');
  if (language && isLanguage(language) && zone && zones.includes(zone) && extra === undefined)
    return { language, zone };
}

// Apply only after management authentication. Never use a previous visitor's preference at sign-in.
export function applyDisplay(c: Context, operations: boolean) {
  const saved = preference(c);
  if (!saved) return;
  if (saved.language === 'tr' || saved.language === 'en') c.set('displayLanguage', saved.language);
  if (operations) c.set('displayZone', saved.zone);
}

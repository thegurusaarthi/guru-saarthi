// WhatsApp messages as changed by admins (Admin page → WhatsApp messages): language → message key → text. Loaded
// with the other settings (config.ts); used by i18n.ts's t(). Nothing is imported here, so any module can use it.

let overrides: Record<string, Record<string, string>> = {};

export const overrideOf = (lang: string, key: string): string | undefined => overrides[lang]?.[key];
export function setOverrides(o: Record<string, Record<string, string>>) {
  overrides = o ?? {};
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Tiny typed i18n, no dependency.
 *
 * - `en` is the source of truth: a nested object of strings, one namespace per area.
 * - `fr` is typed as `Messages`, so a missing (or extra) key is a TypeScript error.
 * - Keys are dot paths ("players.kick"), typed as the `TKey` union.
 * - Interpolation uses `{name}` placeholders: t("players.count", { n: 3 }).
 * - Plurals use sibling keys `<base>_one` / `<base>_other`, picked by `tp(base, n)`
 *   with `Intl.PluralRules` (French treats 0 as singular, English as plural).
 */

export type Lang = "en" | "fr";
export const LANGS: Lang[] = ["en", "fr"];
const STORAGE_KEY = "rcon.lang";

const en = {
  app: {
    unreachable: "Cannot reach the RCON Admin server: {error}",
  },
  lang: {
    label: "Interface language",
    en: "English",
    fr: "French",
  },
  roles: {
    viewer: "Viewer",
    operator: "Operator",
    admin: "Admin",
  },
  common: {
    servers: "Servers",
    all: "All",
    none: "None",
    bots_one: "{n} bot",
    bots_other: "{n} bots",
  },
  nav: {
    dashboard: "Dashboard",
    matches: "Matches",
    tournaments: "Tournaments",
    lan: "LAN events",
    rank: "Rank",
    broadcast: "Broadcast",
    messages: "Messages",
    schedules: "Schedules",
    presets: "Presets",
    chat: "Chat log",
    admin: "Admin",
    agents: "Server manager",
    audit: "Audit log",
    users: "Users",
    settings: "Settings",
    roadmap: "Roadmap",
    plannedTooltip: "{label} (phase {phase})",
    signOut: "Sign out",
    live: "Live",
    reconnecting: "Reconnecting",
  },
  login: {
    mismatch: "Passwords don't match",
    setupTitle: "Create the admin account",
    title: "Sign in to RCON Admin",
    setupDescription: "First run. This account can add servers, users and run every command.",
    description: "Counter-Strike 1.6 · Source · CS2 server control",
    username: "Username",
    password: "Password",
    minLength: "At least 10 characters.",
    confirm: "Confirm password",
    createAccount: "Create account",
    signIn: "Sign in",
  },
  // @@en-end
};

type Messages = { [K in keyof typeof en]: DeepString<(typeof en)[K]> };
type DeepString<T> = T extends string ? string : { [K in keyof T]: DeepString<T[K]> };

const fr: Messages = {
  app: {
    unreachable: "Impossible de joindre le serveur RCON Admin : {error}",
  },
  lang: {
    label: "Langue de l'interface",
    en: "Anglais",
    fr: "Français",
  },
  roles: {
    viewer: "Observateur",
    operator: "Opérateur",
    admin: "Admin",
  },
  common: {
    servers: "Serveurs",
    all: "Tous",
    none: "Aucun",
    bots_one: "{n} bot",
    bots_other: "{n} bots",
  },
  nav: {
    dashboard: "Tableau de bord",
    matches: "Matchs",
    tournaments: "Tournois",
    lan: "Événements LAN",
    rank: "Classement",
    broadcast: "Diffusion",
    messages: "Messages",
    schedules: "Planifications",
    presets: "Préréglages",
    chat: "Historique du chat",
    admin: "Administration",
    agents: "Gestionnaire de serveurs",
    audit: "Journal d'audit",
    users: "Utilisateurs",
    settings: "Paramètres",
    roadmap: "Feuille de route",
    plannedTooltip: "{label} (phase {phase})",
    signOut: "Se déconnecter",
    live: "En direct",
    reconnecting: "Reconnexion…",
  },
  login: {
    mismatch: "Les mots de passe ne correspondent pas",
    setupTitle: "Créer le compte administrateur",
    title: "Connexion à RCON Admin",
    setupDescription: "Premier démarrage. Ce compte peut ajouter des serveurs et des utilisateurs, et exécuter toutes les commandes.",
    description: "Contrôle de serveurs Counter-Strike 1.6 · Source · CS2",
    username: "Nom d'utilisateur",
    password: "Mot de passe",
    minLength: "10 caractères minimum.",
    confirm: "Confirmer le mot de passe",
    createAccount: "Créer le compte",
    signIn: "Se connecter",
  },
  // @@fr-end
};

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type TKey = Leaves<typeof en>;
type PluralBase<K> = K extends `${infer B}_one` ? (`${B}_other` extends TKey ? B : never) : never;
export type PluralKey = PluralBase<TKey>;
export type Vars = Record<string, string | number>;
export type TFn = (key: TKey, vars?: Vars) => string;
export type TpFn = (key: PluralKey, n: number, vars?: Vars) => string;

const DICTS: Record<Lang, Messages> = { en, fr };

function flatten(obj: object, prefix = "", out: Map<string, string> = new Map()): Map<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out.set(prefix + k, v);
    else if (v && typeof v === "object") flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}

const FLAT: Record<Lang, Map<string, string>> = { en: flatten(DICTS.en), fr: flatten(DICTS.fr) };

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function translate(lang: Lang, key: TKey, vars?: Vars): string {
  return interpolate(FLAT[lang].get(key) ?? FLAT.en.get(key) ?? key, vars);
}

export function translatePlural(lang: Lang, key: PluralKey, n: number, vars?: Vars): string {
  const form = new Intl.PluralRules(lang).select(n) === "one" ? "one" : "other";
  return translate(lang, `${key}_${form}` as TKey, { n, ...vars });
}

function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "fr") return stored;
  } catch {
    /* storage unavailable */
  }
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
}

/** Language currently selected, for code outside React (toasts fired from lib/). */
let currentLang: Lang = detectLang();
export const getLang = (): Lang => currentLang;
export const tGlobal: TFn = (key, vars) => translate(currentLang, key, vars);

type DateInput = Date | string | number;
const toDate = (d: DateInput) => (d instanceof Date ? d : new Date(d));

export function formatDate(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleDateString(lang, opts);
}
export function formatTime(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleTimeString(lang, opts);
}
export function formatDateTime(lang: Lang, d: DateInput, opts?: Intl.DateTimeFormatOptions): string {
  return toDate(d).toLocaleString(lang, opts);
}
export function formatNumber(lang: Lang, n: number, opts?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(lang, opts);
}

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: TFn;
  tp: TpFn;
  formatDate: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatTime: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (n: number, opts?: Intl.NumberFormatOptions) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang);

  const setLang = useCallback((l: Lang) => {
    currentLang = l;
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    currentLang = lang;
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: (key, vars) => translate(lang, key, vars),
      tp: (key, n, vars) => translatePlural(lang, key, n, vars),
      formatDate: (d, opts) => formatDate(lang, d, opts),
      formatTime: (d, opts) => formatTime(lang, d, opts),
      formatDateTime: (d, opts) => formatDateTime(lang, d, opts),
      formatNumber: (n, opts) => formatNumber(lang, n, opts),
    }),
    [lang, setLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useT must be used inside <I18nProvider>");
  return ctx;
}

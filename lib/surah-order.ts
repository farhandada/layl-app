/**
 * Where a phone keeps Search's surah order (components/surah-order.tsx). Its
 * own file because the root layout's first-paint script needs the key, and a
 * server component importing from a "use client" file gets a reference, not
 * the string.
 */
export const SURAH_ORDER_KEY = "layl.surahOrder";

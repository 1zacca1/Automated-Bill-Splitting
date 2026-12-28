/** All money in the app is a whole number of minor units (øre / öre). */

export const CURRENCIES = ["NOK", "SEK"] as const;
export type Currency = (typeof CURRENCIES)[number];

/**
 * Reads an amount as people type it or receipts print it ("1 234,50", "129,-",
 * "1.234,50", "45.5") without going through floating point.
 * Returns null when it is not clearly an amount.
 */
export function parseAmount(input: string): number | null {
  let s = input
    .replace(/kr\.?|NOK|SEK/gi, "")
    .replace(/[\s\u00a0\u202f']/g, "")
    .replace(/[−–]/g, "-")
    .replace(/[.,]-$/, "");
  let sign = 1;
  if (s.startsWith("-")) {
    sign = -1;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    // Many tills print discounts with a trailing minus: "50,00-".
    sign = -1;
    s = s.slice(0, -1);
  }
  if (!/^\d[\d.,]*$/.test(s)) return null;

  const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  let whole = s;
  let fraction = "";
  // One or two digits after the last separator are decimals; three are thousands.
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) {
    whole = s.slice(0, lastSep);
    fraction = s.slice(lastSep + 1);
  }
  if (!/^\d+$/.test(whole) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) return null;

  const minor = Number(whole.replace(/[.,]/g, "") + fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  return minor === 0 ? 0 : sign * minor;
}

function parts(minor: number) {
  const digits = String(Math.abs(minor)).padStart(3, "0");
  return { whole: digits.slice(0, -2), fraction: digits.slice(-2), sign: minor < 0 ? "-" : "" };
}

/** "1 234,50 kr" - the same style is used for Norwegian and Swedish kroner. */
export function formatMoney(minor: number): string {
  const { whole, fraction, sign } = parts(minor);
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, "\u00a0");
  return `${sign}${grouped},${fraction}\u00a0kr`;
}

/** "1234,50" - for input fields and for pasting into a payment app. */
export function plainAmount(minor: number): string {
  const { whole, fraction, sign } = parts(minor);
  return `${sign}${whole},${fraction}`;
}

/** "46 kr" - for hints where öre would only be noise. */
export function roughMoney(minor: number): string {
  const rounded = Math.round(minor / 100) * 100;
  return formatMoney(rounded).replace(",00", "");
}

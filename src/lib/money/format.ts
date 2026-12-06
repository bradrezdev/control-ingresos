/**
 * Money utilities — control-ingresos
 *
 * ADR-03: All money is stored as integer cents internally. Formatting and
 * parsing happen only at the UI boundary. Float math must NEVER be used for
 * money in the data layer.
 *
 * This module owns the boundary between:
 *   - display strings ("1,234.50" or "1.234,50")
 *   - cents integers (123450)
 *   - display numbers (1234.5)
 */

const CENTS_PER_UNIT = 100;

const CURRENCY_LOCALE_MAP: Record<string, string> = {
  MXN: "es-MX",
  USD: "en-US",
  EUR: "es-ES",
};

const DEFAULT_LOCALE = "es-MX";

/** Returns the BCP-47 locale appropriate for the given currency code. */
function localeForCurrency(currency: string): string {
  return CURRENCY_LOCALE_MAP[currency.toUpperCase()] ?? DEFAULT_LOCALE;
}

/**
 * Format a cents integer as a localized currency string.
 *
 *   formatCurrency(123450, "MXN")  -> "$1,234.50"
 *   formatCurrency(0, "USD")      -> "$0.00"
 *   formatCurrency(99, "EUR")     -> "0,99 €"
 *
 * Pure: no Date, no global state. Safe to call in render.
 */
export function formatCurrency(cents: number, currency: string): string {
  if (!Number.isFinite(cents)) return "—";
  const locale = localeForCurrency(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / CENTS_PER_UNIT);
}

/**
 * Convert a cents integer to a plain display number (no currency symbol).
 * Useful for inputs and graphs where the symbol would be redundant.
 *
 *   centsToDisplay(123450)  -> 1234.5
 */
export function centsToDisplay(cents: number): number {
  return cents / CENTS_PER_UNIT;
}

/**
 * Convert a display number (with decimals) to a cents integer.
 * Rounds half-to-even (banker's rounding via Math.round).
 *
 *   displayToCents(1234.5)   -> 123450
 *   displayToCents(1234.505) -> 123451
 *   displayToCents(0)        -> 0
 */
export function displayToCents(display: number): number {
  if (!Number.isFinite(display)) return 0;
  return Math.round(display * CENTS_PER_UNIT);
}

/**
 * Parse a typed or pasted amount into integer cents. Supports decimal
 * comma and decimal point and validates grouping before removing it:
 * "1,000", "1.000", "1,000.50" and "1.000,50" retain their magnitude.
 * An empty, malformed or unsafe amount cannot be saved as a valid value.
 */
export function parseCurrencyInput(input: string | null | undefined): number {
  const raw = input?.trim().replace(
    /^[a-zA-Z$€£¥₹\s]+|[a-zA-Z$€£¥₹\s]+$/g,
    "",
  );
  if (!raw || !/^[+-]?[\d.,]+$/.test(raw) || !/\d/.test(raw)) return 0;

  const sign = raw.startsWith("-") ? -1 : 1;
  const unsigned = raw.replace(/^[+-]/, "");
  const separators = [...unsigned].filter(c => c === "." || c === ",");
  const lastSeparator = separators.at(-1);
  let whole = unsigned;
  let fraction = "";

  function ungroup(value: string, separator: string): string | undefined {
    const [first, ...groups] = value.split(separator);
    if (!first || !/^\d{1,3}$/.test(first) || !groups.length ||
        groups.some(group => !/^\d{3}$/.test(group))) return undefined;
    return first + groups.join("");
  }

  if (lastSeparator) {
    const other = lastSeparator === "," ? "." : ",";
    const index = unsigned.lastIndexOf(lastSeparator);
    const before = unsigned.slice(0, index);
    const after = unsigned.slice(index + 1);
    const groupedInteger = unsigned.includes(other) ? undefined : ungroup(unsigned, lastSeparator);
    if (groupedInteger !== undefined) {
      whole = groupedInteger;
    } else if (/^\d{0,2}$/.test(after) && !before.includes(lastSeparator)) {
      const digits = before.includes(other) ? ungroup(before, other) : before;
      if (digits === undefined || !/^\d*$/.test(digits)) return 0;
      whole = digits || "0";
      fraction = after;
    } else {
      return 0;
    }
  }

  // Concatenate before converting to Number so no floating-point rounding
  // or loss of cent precision occurs near the safe-integer boundary.
  const cents = Number(whole + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents !== 0 ? sign * cents : 0;
}

/** Inverse of `formatCurrency` for the most common MXN/USD cases. */
export function parseCurrencyDisplay(
  input: string | null | undefined,
): number {
  return parseCurrencyInput(input);
}

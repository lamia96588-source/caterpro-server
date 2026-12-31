import type { CatalogueItem } from "./catalogue.js";

const AMOUNT =
  /(?:BDT|Tk\.?|Taka|৳)\s*([\d,]*\d(?:\.\d+)?)|([\d,]*\d(?:\.\d+)?)\s*(?:BDT|Tk\b|taka|৳|টাকা)/gi;

const BANGLA_ZERO = 0x09e6;
export const toLatinDigits = (text: string) =>
  text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - BANGLA_ZERO));

const toNumber = (text: string) => Number(text.replaceAll(",", ""));

/** Every number the visitor wrote, with "40k" read as 40,000. */
const numbersIn = (text: string) =>
  [...toLatinDigits(text).matchAll(/([\d,]*\d(?:\.\d+)?)\s*(k\b)?/gi)].map(
    ([, value, thousand]) => toNumber(value!) * (thousand ? 1000 : 1),
  );

/**
 * True when every amount of money in the answer is real: a stored price, that price
 * for the minimum or the asked number of guests, or a number the visitor wrote.
 */
export function hasOnlyRealPrices(
  reply: string,
  { catalogue, guests, asked }: { catalogue: CatalogueItem[]; guests: number; asked: string[] },
) {
  const real = new Set(asked.flatMap(numbersIn));
  for (const { pricePerPerson, minGuests } of catalogue) {
    real.add(pricePerPerson).add(pricePerPerson * minGuests).add(pricePerPerson * guests);
  }
  return [...toLatinDigits(reply).matchAll(AMOUNT)].every(([, before, after]) =>
    real.has(toNumber(before ?? after!)),
  );
}

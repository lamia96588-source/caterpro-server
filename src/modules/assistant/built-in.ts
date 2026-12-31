import type { CatalogueItem } from "./catalogue.js";
import type { ChatMessage } from "./gemini.js";
import { toLatinDigits } from "./prices.js";

/**
 * Answers without a language model, so the chat still works when no Gemini key is set.
 * It reads the event type, guests, budget and food from the question and compares them
 * with the packages on sale. It understands less than Gemini, but it cannot invent anything.
 */

const NUMBER = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|lakh\b)?`;
const CURRENCY = String.raw`(?:bdt|tk\b\.?|taka|৳|টাকা)`;
const SCALE: Record<string, number> = { k: 1000, thousand: 1000, lakh: 100_000 };

const GUESTS = [
  /(\d[\d,]*)\s*\+?\s*(?:guests?|people|persons?|pax|kids|children|friends|colleagues|employees|jon\b|জন)/,
  /(?:guests?|people|persons?|guest count)\s*(?:is|are|:|=)?\s*(\d[\d,]*)/,
  /\bfor\s+(\d[\d,]*)(?![\d,.]|\s*(?:k\b|thousand|lakh|bdt|tk\b|taka|৳|days?|hours?|per\b|jan|feb|mar|apr|may\b|june?\b|july?\b|aug|sep|oct|nov|dec))/,
  /^\s*(\d[\d,]*)\s*[.!]?\s*$/,
];
const BUDGET = [
  new RegExp(`${CURRENCY}\\s*${NUMBER}`),
  new RegExp(`${NUMBER}\\s*${CURRENCY}`),
  new RegExp(`(?:budget|under|within|below|maximum|max|up to)\\D{0,15}?${NUMBER}(?!\\s*(?:guests?|people|persons?))`),
  /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh)\b/,
];
const PER_PERSON = /(?:per|a|each)\s*(?:person|head|guest|plate)|\beach\b/;

const EVENTS: [slug: string, words: RegExp][] = [
  ["wedding", /wedding|marriage|reception|holud|akad|walima|biye|বিয়ে/],
  ["corporate", /corporate|office|meeting|seminar|conference|training|company|অফিস/],
  ["birthday", /birthday|bday|kids'? party|জন্মদিন/],
  ["outdoor", /outdoor|picnic|garden|rooftop|resort|পিকনিক/],
  ["family", /family|dawat|aqiqah|engagement|gathering|relatives|দাওয়াত/],
];

const CHEAP = /cheap|lowest|least expensive|affordable/;
const FAQ: [question: RegExp, answer: string][] = [
  [/discount|negotiat|cheaper price|bargain|quotation/, "Prices on CaterPro are fixed, so there are no discounts or negotiation. Tell me your guest count and budget, and I will look for packages that fit."],
  [/refund|complain|problem|contact|support/, "For a problem or a refund, please write to us on the Contact page. We will look at your booking with you."],
  [/cancel/, "You can cancel a booking from your dashboard while the request is still pending. After the caterer has accepted it, please write to us on the Contact page."],
  [/\bpay|payment|advance|deposit|\bcard\b/, "You pay nothing in advance. After the event is marked as completed, you pay the full amount once, by card, from the booking page in your dashboard."],
  [/(?:what|who) (?:is|are) (?:caterpro|you)/, "CaterPro is a website for booking catering packages in Bangladesh. Tell me your event type, guest count and budget, and I will look for packages that fit."],
  [/review|rating/, "After your event you can leave a review from the booking page in your dashboard."],
  [/\bfree on\b|availab|\bdates?\b|calendar/, "I cannot see the calendars of the caterers. Send a booking request with your date, from tomorrow up to one year ahead, and the caterer will check it."],
  [/how .*(?:book|order|work)|\bbooking\b/, "Open a package, log in and send a request with the date, time, venue and guest count. The caterer accepts or rejects it. You pay only after the event is completed."],
  [/allerg|vegetarian|vegan|halal|nut-free/, "Please check this with the caterer before you book, because I only see the names and descriptions of the dishes. You can write your needs in the special instructions of the booking."],
];

const CONTENTS = /what(?:'s| is| are|s)? in\b|\bmenu|dish|includ|contain|contents|tell me about|details|explain/;
const RECOMMEND = /suggest|recommend|package|cheap|price|cost|food|catering|which|options?/;
const COMMON = new Set(["with", "plain", "mixed", "fresh", "special", "table", "water", "bottled", "selection", "party", "green", "garden", "classic"]);

const money = (amount: number) => `BDT ${amount.toLocaleString("en-US")}`;
const listed = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const found = text.match(pattern);
    if (found) return Number(found[1]!.replaceAll(",", "")) * (SCALE[found[2] ?? ""] ?? 1);
  }
}

/** The newest message that says it wins, so a customer can change their mind. */
function newest<T>(texts: string[], read: (text: string) => T | undefined) {
  for (const text of [...texts].reverse()) {
    const value = read(text);
    if (value !== undefined) return value;
  }
}

function readBudget(text: string) {
  const amount = firstMatch(text, BUDGET);
  return amount ? { amount, isPerPerson: PER_PERSON.test(text) } : undefined;
}

function readFoods(text: string, catalogue: CatalogueItem[]) {
  const known = new Set(
    catalogue
      .flatMap(({ menu }) => menu.flatMap(({ name }) => name.toLowerCase().split(/[^a-z]+/)))
      .filter((word) => word.length > 3 && !COMMON.has(word)),
  );
  const wanted: string[] = [];
  const unwanted: string[] = [];
  for (const clause of text.split(/[,.;!?]|\bbut\b/)) {
    const isRefused = /\b(?:no|not|without|don't|avoid|except)\b/.test(clause);
    for (const word of clause.split(/[^a-z]+/)) {
      if (known.has(word)) (isRefused ? unwanted : wanted).push(word);
    }
  }
  return { wanted, unwanted };
}

const serves = (item: CatalogueItem, food: string) =>
  item.menu.some(({ name, description }) => `${name} ${description}`.toLowerCase().includes(food));

const describe = (item: CatalogueItem) =>
  `${item.name} has ${listed(item.menu.map(({ name }) => name))}. It costs ${money(item.pricePerPerson)} per person, for at least ${item.minGuests} guests.`;

export function answerFromCatalogue(messages: ChatMessage[], catalogue: CatalogueItem[]) {
  const texts = messages
    .filter(({ role }) => role === "user")
    .map(({ text }) => toLatinDigits(text).toLowerCase().replaceAll("’", "'"));
  const question = texts.at(-1) ?? "";

  const readGuests = (text: string) => {
    const count = firstMatch(text, GUESTS);
    return count && Number.isInteger(count) && count <= 10_000 ? count : undefined;
  };
  const readEvent = (text: string) => EVENTS.find(([, words]) => words.test(text))?.[0];

  const guests = newest(texts, readGuests) ?? 0;
  const budget = newest(texts, readBudget);
  const event = newest(texts, readEvent);
  const foods = readFoods(question, catalogue);
  const reply = (text: string, items: CatalogueItem[] = []) => ({
    reply: text,
    packages: items.slice(0, 3).map(({ code }) => code),
    guests,
  });

  if (catalogue.length === 0) return reply("There are no packages on sale right now. Please look again later.");

  const named = catalogue.filter(({ name }) => question.includes(name.toLowerCase()));
  if (named.length > 0) return reply(named.slice(0, 3).map(describe).join("\n\n"), named);

  const saysNeeds = readGuests(question) !== undefined || readBudget(question) !== undefined;
  if (!saysNeeds) {
    const known = FAQ.find(([words]) => words.test(question));
    if (known) return reply(known[1]);
  }

  const inEvent = catalogue.filter(({ category }) => !event || category?.slug.includes(event));
  if (!saysNeeds && CONTENTS.test(question) && event && inEvent.length > 0) {
    return reply(inEvent.slice(0, 3).map(describe).join("\n\n"), inEvent);
  }

  const hasFood = foods.wanted.length > 0 || foods.unwanted.length > 0;
  if (!saysNeeds && !readEvent(question) && !hasFood && !RECOMMEND.test(question)) {
    return reply(
      /^\s*(?:hi|hello|hey|salam|assalam|thanks|thank you|ok)\b/.test(question)
        ? "Hello! Tell me your event type, guest count and budget, and I will look for packages that fit."
        : "I can only help with catering on CaterPro. Tell me your event type, guest count and budget, or ask about booking and payment.",
    );
  }

  const suitable = inEvent.filter((item) => !foods.unwanted.some((food) => serves(item, food)));
  if (suitable.length === 0) {
    return reply("I found no package like that on sale right now. Try another event type or other dishes.");
  }

  const score = (item: CatalogueItem) => foods.wanted.filter((food) => serves(item, food)).length;
  const limit = budget && (budget.isPerPerson ? budget.amount : guests ? budget.amount / guests : undefined);
  const hasSeats = (item: CatalogueItem) => !guests || guests >= item.minGuests;
  const isAffordable = (item: CatalogueItem) => !limit || item.pricePerPerson <= limit;
  const byPrice = CHEAP.test(question) ? 1 : -1;
  const fits = suitable
    .filter((item) => hasSeats(item) && isAffordable(item) && (foods.wanted.length === 0 || score(item) > 0))
    .sort((a, b) => score(b) - score(a) || byPrice * (a.pricePerPerson - b.pricePerPerson));

  if (fits.length > 0) {
    const names = listed(fits.slice(0, 3).map(({ name }) => name));
    if (!guests) return reply(`You could look at ${names}. How many guests are you expecting?`, fits);
    if (!budget) return reply(`For ${guests} guests you could look at ${names}. What is your budget?`, fits);
    const best = fits[0]!;
    return reply(
      `${names} ${fits.length > 1 ? "fit" : "fits"} your guest count and budget. ${best.name} costs ${money(best.pricePerPerson * guests)} for ${guests} guests.`,
      fits,
    );
  }

  // Nothing fits: name the nearest one and say what is different
  const closest = [...suitable].sort(
    (a, b) =>
      score(b) - score(a) ||
      Number(hasSeats(b)) - Number(hasSeats(a)) ||
      Number(isAffordable(b)) - Number(isAffordable(a)) ||
      (hasSeats(a) ? a.pricePerPerson - b.pricePerPerson : a.minGuests - b.minGuests),
  )[0]!;
  const reasons = [
    !hasSeats(closest) && `it needs at least ${closest.minGuests} guests`,
    !isAffordable(closest) && `it costs ${money(closest.pricePerPerson)} per person, which is over your budget`,
    foods.wanted.length > 0 && score(closest) === 0 && "it does not have the dish you asked for",
  ].filter((reason) => reason !== false);
  return reply(`Nothing matches all of that. The closest is ${closest.name}, but ${listed(reasons)}.`, [closest]);
}

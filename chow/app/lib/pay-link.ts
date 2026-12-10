// A household says how to be paid in its own words (Profile.payNote: "paypal.me/sam", "monzo.me/sam or cash",
// "paypal.me/sam / $sam", "04-00-04 12345678"). When those words carry links to any of six pay pages, Money offers each
// as one tap, with what's owed filled in where the page's address takes an amount. chow only opens the page: the paying
// is done there.
//
// Nothing of the note reaches a link but a handle. The address is built here, on the provider's own https host, and
// the handle is letters, digits and . _ - only, starting with a letter or digit: there is no scheme, host, path or
// query for a note to slip in, whatever else it says.

export type PayProvider = "PayPal" | "Monzo" | "Revolut" | "Venmo" | "Cash App" | "Wise";

export type PayLink = {
  provider: PayProvider;
  url: string;
  /** Whether `url` carries the amount, so there's nothing left to type on the page. */
  prefilled: boolean;
  /** Whether the note is its links and nothing more: then there's nothing to say beside their buttons. */
  onlyLink: boolean;
};

/** What's owed, to fill in. `memo`: a few words for the pages that take a note with it (the group's name). */
export type Owed = { cents: number; currency: string; memo?: string };

// One word of a note, read as a link: http(s):// and www. or neither, a host, then its path; any query or fragment is
// left behind. Read from the word's first letter, so a host that is only the tail of another ("evil-paypal.me"), comes
// after an @, or sits in another site's path or query is no match. No `u` flag on any of these: with it, `i` lets
// look-alikes such as the Kelvin sign pass for ASCII letters.
const LINK = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+)\/([^?#]*)/i;
const HANDLE = "([a-z0-9][a-z0-9._-]{0,39})";
// An amount already on a link ("/20", "/12.50GBP"): let through and dropped, since what's owed goes in its place.
const AMOUNT = "(?:/\\d+(?:\\.\\d\\d?)?(?:[a-z]{3})?)?";
const path = (shape: string) => new RegExp(`^${shape}/?$`, "i");

/** Each host a pay page is on, and the whole of the path it has there: anything more, or less, is not one. */
const PAGES = new Map<string, { provider: PayProvider; path: RegExp }>([
  ["paypal.me", { provider: "PayPal", path: path(HANDLE + AMOUNT) }],
  ["paypal.com", { provider: "PayPal", path: path("paypalme/" + HANDLE + AMOUNT) }],
  ["monzo.me", { provider: "Monzo", path: path(HANDLE + AMOUNT) }],
  ["revolut.me", { provider: "Revolut", path: path(HANDLE) }],
  // /code is Venmo's QR page, not a person.
  ["venmo.com", { provider: "Venmo", path: path("(?:u/)?(?!(?:u|code)/?$)" + HANDLE) }],
  ["account.venmo.com", { provider: "Venmo", path: path("u/" + HANDLE) }],
  ["cash.app", { provider: "Cash App", path: path("\\$?" + HANDLE + AMOUNT) }],
  ["wise.com", { provider: "Wise", path: path("pay/me/" + HANDLE) }],
]);

// A Cash App name written by itself ("$sam"), the whole of a word: a $ and then a letter, so never an amount ("$25",
// "$12.50"). Nor one led by a dollar's own letters, as some write them ("$US25", "$A12.50", "$USD").
const CASHTAG = /^\$([a-z][a-z0-9._-]{0,39})$/i;
const DOLLARS = /^(?:[acs]|usd?|aud?|cad?|nzd?|hkd?|sgd?)(?:\d[\d.]*)?$/i;

// Not what keeps a link safe (see above): a note with one of these in it is up to something, and gets no button at all.
const SCRIPT = /\b(?:javascript|vbscript|data|blob|file):\S/i;

/** Whose pay page a word links to, if it links to one. */
function pageOf(word: string): { provider: PayProvider; handle: string } | null {
  // Quotes and brackets around a link, and the sentence's punctuation after it, aren't part of it.
  const bare = word.replace(/^[("'“‘[{<]+/, "").replace(/[)"'”’\]}>.:!?…]+$/, "");
  const tag = CASHTAG.exec(bare)?.[1];
  if (tag) return DOLLARS.test(tag) ? null : { provider: "Cash App", handle: tag };
  const link = LINK.exec(bare);
  const page = PAGES.get(link?.[1]?.toLowerCase() ?? "");
  const handle = page?.path.exec(link?.[2] ?? "")?.[1];
  return page && handle ? { provider: page.provider, handle } : null;
}

/**
 * `text` as a note in a query: one line of 60 characters at most. Spaces go as %20, since a + is only a space to a
 * form; and an apostrophe is escaped too, as a browser would on the way out, so the address is opened as it's written.
 */
function memoOf(text: string | undefined): string {
  const line = Array.from((text ?? "").replace(/\s+/g, " ").trim()).slice(0, 60).join("").trim();
  try {
    return encodeURIComponent(line).replace(/'/g, "%27");
  } catch {
    return ""; // half of an emoji can't be encoded: go without the note
  }
}

/**
 * The provider's page for `handle`, with what's owed filled in where chow knows its address takes an amount in that
 * currency: PayPal in any of chow's three, Monzo in pounds, Venmo and Cash App in dollars. Otherwise the plain page,
 * never an amount that could be read in another currency.
 */
function pageFor(provider: PayProvider, handle: string, owed: Owed | undefined): Pick<PayLink, "url" | "prefilled"> {
  const amount = owed && Number.isSafeInteger(owed.cents) && owed.cents > 0 ? (owed.cents / 100).toFixed(2) : "";
  const currency = amount ? owed?.currency ?? "" : "";
  const memo = memoOf(owed?.memo);
  const plain = (url: string) => ({ url, prefilled: false });
  const filled = (url: string) => ({ url, prefilled: true });
  switch (provider) {
    case "PayPal": {
      const page = `https://paypal.me/${handle}`;
      return ["GBP", "USD", "EUR"].includes(currency) ? filled(`${page}/${amount}${currency}`) : plain(page);
    }
    case "Monzo": {
      const page = `https://monzo.me/${handle}`;
      return currency === "GBP" ? filled(`${page}/${amount}${memo ? `?d=${memo}` : ""}`) : plain(page);
    }
    case "Venmo":
      return currency === "USD"
        ? filled(`https://venmo.com/${handle}?txn=pay&amount=${amount}${memo ? `&note=${memo}` : ""}`)
        : plain(`https://venmo.com/u/${handle}`);
    case "Cash App": {
      const page = `https://cash.app/$${handle}`;
      return currency === "USD" ? filled(`${page}/${amount}`) : plain(page);
    }
    // These two are opened as they are: the amount is typed on the page.
    case "Revolut":
      return plain(`https://revolut.me/${handle}`);
    case "Wise":
      return plain(`https://wise.com/pay/me/${handle}`);
  }
}

/**
 * Every one-tap pay link in a household's `note`, in the order it gives them, one for each provider (the first of
 * each): none for bank details, "cash is fine" or a link to anywhere else. The note's words are told apart by spaces,
 * commas and semicolons, so links sit side by side however they're joined ("paypal.me/sam, $sam", "paypal.me/sam or
 * monzo.me/sam", "paypal.me/sam / $sam"). With `owed`, each link carries that amount where its provider takes one;
 * without, it is their page. `onlyLink` is the same on all of them: whether the links are all the note says.
 */
export function payLinks(note: string | undefined, owed?: Owed): PayLink[] {
  if (!note || SCRIPT.test(note)) return [];
  const pages = new Map<PayProvider, string>();
  let more = false;
  for (const word of note.split(/[\s,;]+/)) {
    const page = pageOf(word);
    const first = page ? pages.get(page.provider) : undefined;
    if (page && first === undefined) pages.set(page.provider, page.handle);
    // Still something to say beside the buttons: another name with a provider that has one, or any word but the "or"
    // and "and" between links.
    else if (page ? first?.toLowerCase() !== page.handle.toLowerCase() : /[\p{L}\p{N}]/u.test(word) && !/^(?:or|and)$/i.test(word)) more = true;
  }
  return Array.from(pages, ([provider, handle]) => ({ provider, ...pageFor(provider, handle, owed), onlyLink: !more }));
}

/** The first pay link in a household's `note` (see payLinks), or null when it has none. */
export function payLink(note: string | undefined, owed?: Owed): PayLink | null {
  return payLinks(note, owed)[0] ?? null;
}

/**
 * What each provider's link starts with, as short as it's read here: with a name after it, the two are a link. So nobody
 * saying how to be paid has to remember an address ("paypal.me/" and their name, "$" and their Cash App name).
 */
export const PAY_STARTS: readonly { provider: PayProvider; start: string }[] = [
  { provider: "PayPal", start: "paypal.me/" },
  { provider: "Cash App", start: "$" },
  { provider: "Venmo", start: "venmo.com/u/" },
  { provider: "Monzo", start: "monzo.me/" },
  { provider: "Revolut", start: "revolut.me/" },
  { provider: "Wise", start: "wise.com/pay/me/" },
];

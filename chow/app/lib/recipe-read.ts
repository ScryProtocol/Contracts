import type { FoodStyle } from "./types";
import { ALLERGENS } from "./words.ts";

/**
 * What a recipe's own words say about it: which of the 14 allergens it holds, and the food style it suits. Plain
 * module (nothing here runs on import but the tables), so the rules run under node:test and on the screens alike.
 *
 * Nothing here is a promise. A recipe names its allergens in free text, and a cook can miss one, so the ingredients'
 * names are read as well: "butter" is dairy whether or not anyone said so, and soy sauce is soy and, nearly always,
 * wheat. The reading leans towards finding too much, since it's used to leave recipes out for someone with an allergy
 * and to say a dish is vegan: stock is read as celery, a Thai curry paste as shrimp, kimchi as fish and shrimp. It
 * can't see inside a jar, so every screen that uses it says to check the labels.
 */

/** One of the 14, in the words of ALLERGENS ("Tree nuts"). */
export type Allergen = string;

const A = Object.fromEntries(ALLERGENS.map((a) => [a.toLowerCase(), a])) as Record<string, Allergen>;
const GLUTEN = A["gluten"]!, DAIRY = A["dairy"]!, EGGS = A["eggs"]!, NUTS = A["tree nuts"]!, PEANUTS = A["peanuts"]!, SOY = A["soy"]!,
  FISH = A["fish"]!, CRUSTACEANS = A["crustaceans"]!, MOLLUSCS = A["molluscs"]!, SESAME = A["sesame"]!, CELERY = A["celery"]!,
  MUSTARD = A["mustard"]!, LUPIN = A["lupin"]!, SULPHITES = A["sulphites"]!;

/** Text as it's read here: lower case, accents off ("crème" is "creme"), curly quotes straightened. */
export const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}+/gu, "").replace(/[’‘]/g, "'").toLowerCase();

/* ---------- words that look like an allergen and aren't, taken out before anything is read ---------- */

const PLANT = "coconut|rice|hemp|pea|cocoa|shea|apple|plant|oat|almond|soya?|cashew|hazelnut|walnut|peanut|nut|seed|sunflower|pumpkin|sesame";
const NOT_WHEAT = "rice|corn|maize|gram|chickpea|besan|coconut|buckwheat|tapioca|potato|cassava|almond|masa|teff|sorghum|millet|quinoa|lentil|pea|soya?|chestnut|hazelnut|lupin";
/**
 * Each takes a phrase and leaves what still counts: "oat milk" is no milk but is still oats, "peanut butter" is no
 * butter but is still peanuts, and "butter beans" are beans. In order, each on what the one before left.
 */
const NOT_WHAT_IT_SAYS: [RegExp, string][] = [
  [new RegExp(`\\b(${PLANT})[\\s-]+(?:milk|cream|butter|yogh?urt|cheese|drink|spread)\\b`, "g"), "$1"],
  [/\bbutter[\s-]?(beans?|lettuce)\b/g, "$1"],
  [/\bcream of tartar\b/g, ""],
  [/\bcream crackers\b/g, "crackers"],
  [/\bbean curd\b/g, "tofu"],
  [/\b(?:king )?oyster mushrooms?\b/g, "mushrooms"],
  [/\b(?:pine|tiger)[\s-]?nuts?\b/g, ""],
  [/\bwater chestnuts?\b/g, ""],
  // A nut named as a nut is that nut, and "nuts" by itself is left to mean any of them, peanuts too.
  [/\b(cashew|brazil|pecan|macadamia|pistachio|almond|walnut)[\s-]nuts?\b/g, "$1"],
  [/\bhazel[\s-]nuts?\b/g, "hazelnut"],
  [/\btree[\s-]nuts?\b/g, "treenut"],
  [/\bmonkey[\s-]nuts?\b/g, "peanuts"],
  [/\bginger (?:beer|ale)\b/g, "ginger"],
  [/\brice paper(?: wrappers?)?\b/g, "rice paper"],
  [/\brice wine\b/g, "rice"],
  [/\b(rice|glass|cellophane|mung bean|sweet potato|konjac|shirataki|courgette|zucchini|kelp)(?: stick)? (?:vermicelli noodles|noodles|vermicelli)\b/g, "$1"],
  [/\b(corn|maize|masa) (?:tortillas?|chips|tacos?|taco shells)\b/g, "$1"],
  [/\btortilla chips\b/g, "corn chips"],
  [new RegExp(`\\b(${NOT_WHEAT}) flour\\b`, "g"), "$1"],
  [/\bkidney beans?\b/g, "beans"],
  [/\b(?:beef|ox ?heart) tomato(?:es)?\b/g, "tomatoes"],
  [/\bgoat'?s?[\s-]+(cheese|milk|yogh?urt|curd|butter)\b/g, "$1"],
  [/\blamb'?s lettuce\b/g, "lettuce"],
  [/\bvegetable suet\b/g, ""],
  [/\b(crab|lobster|coconut) ?meat\b/g, "$1"],
  [/\b(cauliflower|celeriac|aubergine|cabbage|tuna|salmon|swordfish|cod|halloumi|mushroom) steaks?\b/g, "$1"],
];

/* ---------- "gluten-free pasta", "vegan mayonnaise": what an ingredient says it's free of ---------- */

const FREE_OF: [RegExp, Allergen[]][] = [
  [/\b(?:gluten|wheat)[\s-]*free\b/g, [GLUTEN]],
  [/\b(?:dairy|lactose|milk)[\s-]*free\b|\bnon[\s-]dairy\b/g, [DAIRY]],
  [/\beggs?[\s-]*free\b/g, [EGGS]],
  [/\bnuts?[\s-]*free\b/g, [NUTS, PEANUTS]],
  [/\bpeanuts?[\s-]*free\b/g, [PEANUTS]],
  [/\bsoya?[\s-]*free\b/g, [SOY]],
  [/\bsesame[\s-]*free\b/g, [SESAME]],
  [/\bfish[\s-]*free\b/g, [FISH]],
  [/\bvegan\b|\bplant[\s-]based\b/g, [DAIRY, EGGS, FISH, CRUSTACEANS, MOLLUSCS]],
  [/\b(?:vegetarian|veggie)\b/g, [FISH, CRUSTACEANS, MOLLUSCS]],
];

/* ---------- the words that point to each allergen ---------- */

const words = (list: string) => new RegExp(`\\b(?:${list})\\b`);
const PASTA = "pasta|spaghetti|penne|rigatoni|fusilli|linguine|tagliatelle|lasagne|lasagna|macaroni|orzo|farfalle|orecchiette|pappardelle|conchiglie|tortellini|ravioli|gnocchi|bucatini|ditalini|fettuccine|cannelloni|vermicelli";
const BREAD = "bread\\w*|panko|baguettes?|ciabattas?|sourdough|focaccia|brioche|buns?|pitt?as?|naans?|chapatt?is?|rotis?|parathas?|flatbreads?|tortillas?|wraps?|croutons?|crackers?|toast|crumpets?|bagels?|muffins?|rusk|loaf|loaves";
const CHEESE = "cheeses?|cheddar|parmesan|parmigiano|pecorino|grana padano|mozzarella|feta|halloumi|paneer|ricotta|mascarpone|gruyere|emmental|gouda|brie|camembert|stilton|gorgonzola|burrata|manchego|cotija|queso|comte|taleggio|provolone|edam|raclette|labneh|fromage";
const FISHES = "fish\\w*|salmon|tuna|cod|haddock|hake|pollock|coley|mackerel|sardines?|anchov(?:y|ies)|trout|sea ?bass|bream|sole|plaice|halibut|monkfish|kippers?|herrings?|tilapia|swordfish|snapper|eel|bonito|dashi|nam pla|worcestershire|caviar|roe|taramasalata|furikake";
const SHELLS = "prawns?|shrimps?|crab|crabmeat|lobsters?|langoustines?|crayfish|scampi|krill|belacan";
const SOFT_SHELLS = "mussels?|clams?|squid|calamari|octopus|oysters?|scallops?|cockles?|whelks?|snails?|escargots?|cuttlefish|abalone";
/** Fermented bean pastes and sauces are soya beans, and nearly always wheat flour with them. */
const BEAN_PASTE = "(?:chilli|chili|black|yellow|broad) bean (?:paste|sauce)|doubanjiang";
/** Yeast extract is brewer's yeast, grown on barley, and the best-known jar of it has celery too. */
const YEAST_EXTRACT = "yeast extract|marmite|vegemite";
/** Thai curry pastes are pounded with shrimp paste more often than not. */
const THAI_PASTE = "(?:thai|red|green|yellow|massaman|panang|penang|laksa|tom yum)(?: thai)? (?:curry )?paste";

/** In the order of ALLERGENS. A word may point to several: soy sauce is soy and wheat. */
const POINTS_TO: [Allergen, RegExp][] = [
  [GLUTEN, words(`gluten|wheat\\w*|wholewheat|barley|rye|spelt|farro|freekeh|seitan|oats?|oatmeal|oatcakes?|malt\\w*|couscous|bulgur|bulghur|semolina|flour|${PASTA}|noodles?|udon|ramen|soba|${BREAD}|pastry|filo|phyllo|wrappers?|dumplings?|gyoza|wontons?|batter|beer|ale|stout|lager|soy sauce|soya sauce|shoyu|kecap manis|teriyaki|ponzu|hoisin|oyster sauce|gochujang|shaoxing|worcestershire|gravy|sausages?|bechamel|scampi|fish ?fingers|yorkshire puddings?|cereals?|${BEAN_PASTE}|black(?: rice)? vinegar|chinkiang|${YEAST_EXTRACT}|crispy (?:fried )?(?:onions|shallots)`)],
  [DAIRY, words(`dairy|lactose|milk|buttermilk|butter|ghee|cream|creme|${CHEESE}|yogh?urts?|curd|kefir|quark|skyr|custard|whey|casein|raita|tzatziki|bechamel|pesto|chocolate|naans?|brioche|yorkshire puddings?`)],
  [EGGS, words("eggs?|mayonnaise|mayo|aioli|meringues?|hollandaise|brioche|yorkshire puddings?|quorn")],
  [NUTS, words("treenut|nuts?|almonds?|hazelnuts?|walnuts?|cashews?|pecans?|pistachios?|brazils?|macadamias?|marzipan|praline|frangipane|pesto|dukkah")],
  [PEANUTS, words("peanuts?|groundnuts?|satay|nuts?")],
  [SOY, words(`soya?|soybeans?|soyabeans?|tofu|tempeh|edamame|miso|tamari|shoyu|kecap manis|teriyaki|ponzu|hoisin|oyster sauce|gochujang|doenjang|natto|tvp|chocolate|${BEAN_PASTE}`)],
  [FISH, words(`${FISHES}|kimchi`)],
  [CRUSTACEANS, words(`crustaceans?|shellfish|${SHELLS}|${THAI_PASTE}|kimchi`)],
  [MOLLUSCS, words(`molluscs?|mollusks?|shellfish|${SOFT_SHELLS}`)],
  [SESAME, words("sesame|tahini|hummus|houmous|za'?atar|gomashio|furikake|halva|halwa|dukkah|hoisin")],
  [CELERY, words(`celery|celeriac|stock|bouillon|broth|gravy|ketchup|${YEAST_EXTRACT}`)],
  [MUSTARD, words("mustard\\w*|dijon|piccalilli|mayonnaise|mayo|curry powder")],
  [LUPIN, words("lupins?|lupine")],
  [SULPHITES, words("sulphites?|sulfites?|sulphur dioxide|sulfur dioxide|wine|cider|sherry|vermouth|marsala|balsamic|dijon|dried apricots?|dried fruit|raisins?|sultanas?|sausages?")],
];

const cleared = (text: string) => NOT_WHAT_IT_SAYS.reduce((t, [phrase, left]) => t.replace(phrase, left), text);

/**
 * The allergens (of the 14, in their order) a line points to: an ingredient's name, or an allergen as a cook named
 * it ("milk", "shellfish", "nuts"). "Nuts" unqualified is read as tree nuts and peanuts both, and "shellfish" as
 * crustaceans and molluscs both.
 */
export function allergensIn(line: string): Allergen[] {
  let text = plainText(line);
  const free = new Set<Allergen>();
  for (const [phrase, of] of FREE_OF) {
    text = text.replace(phrase, () => { of.forEach((a) => free.add(a)); return " "; });
  }
  text = cleared(text);
  return POINTS_TO.filter(([allergen, pattern]) => !free.has(allergen) && pattern.test(text)).map(([allergen]) => allergen);
}

/** What a recipe needs to be read: its ingredients' names and the allergens it names. A saved recipe's summary is one. */
export type Readable = { items: readonly string[]; allergens: readonly string[] };

export type RecipeRead = {
  /** Every one of the 14 the recipe holds, named or spotted, in the order of ALLERGENS. */
  holds: Allergen[];
  /** Those of them the recipe names itself. */
  named: Allergen[];
  /** Those nobody named, each with the ingredients that point to it: said beside the recipe, to be checked. */
  spotted: { allergen: Allergen; from: string[] }[];
  /** The ingredients that point to each one it holds, named or not: none for one that's named and nothing points to. */
  sources: ReadonlyMap<Allergen, string[]>;
  /** Allergens the recipe names that are none of the 14 ("kiwi"), as written. */
  others: string[];
  /** The strictest food style the recipe suits, as far as its words say. */
  style: FoodStyle;
};

/* ---------- the food style a recipe suits ---------- */

const MEAT = words("meat\\w*|chicken|turkey|duck|goose|beef|pork|lamb|mutton|goat|veal|venison|rabbit|pheasant|bacon|lardons?|ham|gammon|sausage\\w*|chorizo|salami|pepperoni|prosciutto|pancetta|guanciale|nduja|mortadella|bresaola|pastrami|mince|steaks?|brisket|spare ?ribs?|short ribs?|oxtail|livers?|kidneys?|chops?|black pudding|haggis|lard|suet|dripping|gelatine?|bone broth");
const HONEY = words("honey");
/** "Vegan sausages", "Quorn mince", "jackfruit ribs": not what the second word says. */
const NOT_MEAT = /\b(?:vegan|plant[\s-]based|vegetarian|veggie|meat[\s-]?free|meatless|quorn|soya?|tofu|seitan|jackfruit)\b/;
const STRICTEST_FIRST: FoodStyle[] = ["vegan", "vegetarian", "pescatarian", "meat"];

function styleFrom(items: readonly string[], holds: ReadonlySet<Allergen>): FoodStyle {
  const meaty = items.some((item) => {
    const text = cleared(plainText(item));
    return MEAT.test(text) && !NOT_MEAT.test(text);
  });
  if (meaty) return "meat";
  if (holds.has(FISH) || holds.has(CRUSTACEANS) || holds.has(MOLLUSCS)) return "pescatarian";
  if (holds.has(DAIRY) || holds.has(EGGS)) return "vegetarian";
  // Honey, and anything sold as vegetarian rather than vegan ("vegetarian sausages" are often bound with egg).
  const notVegan = items.some((item) => {
    const text = plainText(item);
    return !/\bvegan\b/.test(text) && (HONEY.test(text) || /\b(?:vegetarian|veggie)\b/.test(text));
  });
  return notVegan ? "vegetarian" : "vegan";
}

/** Whether a dish of style `is` can be served to someone who eats `wanted`: a vegan dish suits everyone, a meat dish only meat eaters. */
export const suitsStyle = (is: FoodStyle, wanted: FoodStyle) => STRICTEST_FIRST.indexOf(is) <= STRICTEST_FIRST.indexOf(wanted);

const reads = new WeakMap<Readable, RecipeRead>();

/**
 * A recipe read for its allergens and its food style. The allergens it names are taken at their word, and its
 * ingredients are read for the ones it doesn't name. Read once per recipe: asking again for the same one costs nothing.
 */
export function readRecipe(r: Readable): RecipeRead {
  const known = reads.get(r);
  if (known) return known;
  const named = new Set<Allergen>();
  const others: string[] = [];
  // A summary from before allergens were listed with it has none: read as naming nothing.
  for (const name of r.allergens ?? []) {
    const found = allergensIn(name);
    if (found.length) found.forEach((a) => named.add(a));
    else if (name.trim()) others.push(name.trim());
  }
  const from = new Map<Allergen, string[]>();
  for (const item of r.items) {
    for (const a of allergensIn(item)) from.set(a, [...(from.get(a) ?? []), item]);
  }
  const holds = ALLERGENS.filter((a) => named.has(a) || from.has(a));
  const read: RecipeRead = {
    holds,
    named: ALLERGENS.filter((a) => named.has(a)),
    spotted: ALLERGENS.filter((a) => !named.has(a) && from.has(a)).map((allergen) => ({ allergen, from: from.get(allergen)! })),
    sources: from,
    others,
    style: styleFrom(r.items, new Set(holds)),
  };
  reads.set(r, read);
  return read;
}

/* ---------- leaving things out: the allergens, and anything else, someone can't eat ---------- */

/** Most things to leave out at once, and the longest one typed in may be. */
export const AVOID_LIMITS = { count: 20, word: 30 };

const isAllergen = (name: string) => ALLERGENS.includes(name);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Something to leave out, as it's kept: one or more of the 14 where the words name them ("milk" is Dairy, "shellfish"
 * is Crustaceans and Molluscs), else the word itself, lower case ("kiwi"). Nothing for nothing typed.
 */
export function avoidOf(typed: string): string[] {
  const word = typed.trim().replace(/\s+/g, " ").slice(0, AVOID_LIMITS.word);
  if (!word) return [];
  const exact = ALLERGENS.find((a) => a.toLowerCase() === word.toLowerCase());
  if (exact) return [exact];
  const found = allergensIn(word);
  // Only when the whole of what was typed is an allergen's own name: "milk" is Dairy, and "oat milk" is left as typed.
  return found.length && NAMES_AN_ALLERGEN.test(plainText(word)) ? found : [plainText(word)];
}
/** What someone types to mean one of the 14 itself, rather than a food that happens to hold it. */
const NAMES_AN_ALLERGEN = /^(?:gluten|wheat|dairy|milk|lactose|eggs?|tree[\s-]nuts?|nuts?|peanuts?|soya?|fish|crustaceans?|shellfish|molluscs?|mollusks?|sesame|celery|mustard|lupins?|sulphites?|sulfites?)$/;

/** A list of things to leave out, each once, in the order of ALLERGENS and then as typed. */
export function avoidList(list: readonly string[], limit = AVOID_LIMITS.count): string[] {
  const all = list.flatMap(avoidOf);
  const typed = [...new Set(all.filter((a) => !isAllergen(a)))];
  return [...ALLERGENS.filter((a) => all.includes(a)), ...typed].slice(0, limit);
}

/** Something left out that a recipe holds, and the ingredients that say so: none where the recipe only names it. */
export type Avoided = { avoid: string; from: string[] };

/**
 * Which of the things to leave out a recipe holds, each with the ingredients behind it: an allergen it names or its
 * ingredients point to, or a word found at the start of a word of an ingredient or of an allergen it names ("kiwi"
 * finds "kiwis"). None means it can stay.
 */
export function avoidedIn(r: Readable, avoid: readonly string[]): Avoided[] {
  if (!avoid.length) return [];
  const read = readRecipe(r);
  const found: Avoided[] = [];
  for (const a of avoid) {
    if (isAllergen(a)) {
      if (read.holds.includes(a)) found.push({ avoid: a, from: read.sources.get(a) ?? [] });
      continue;
    }
    const word = new RegExp(`\\b${escapeRe(plainText(a))}`);
    const from = r.items.filter((item) => word.test(plainText(item)));
    if (from.length || (r.allergens ?? []).some((named) => word.test(plainText(named)))) found.push({ avoid: a, from });
  }
  return found;
}

/** Which of the things to leave out a recipe holds (see avoidedIn). None means it can stay. */
export const holdsAvoided = (r: Readable, avoid: readonly string[]): string[] => avoidedIn(r, avoid).map((a) => a.avoid);

/** "gluten", "tree nuts", "kiwi": something left out, as a sentence says it. */
export const avoidWord = (a: string) => a.toLowerCase();

/* ---------- a search that says what to leave out: "curry no nuts", "gluten-free", "nut allergy", "vegan" ---------- */

export type Asked = { words: string; avoid: string[]; style: FoodStyle | "" };

const STYLE_WORD: Record<string, FoodStyle> = { vegan: "vegan", vegetarian: "vegetarian", veggie: "vegetarian", pescatarian: "pescatarian", pescetarian: "pescatarian" };
/** One thing named, and several: "nuts", "tree nuts", "eggs or dairy", "gluten, soy and no sesame". */
const ITEM = "(?:tree )?[a-z']+";
const LIST = `${ITEM}(?:(?:\\s*,\\s*(?:(?:and|or)\\s+)?|\\s*&\\s*|\\s+(?:or|and|nor)\\s+)(?:(?:no|without)\\s+)?${ITEM})*`;
const FREE_WORDS = new RegExp(`\\b(${LIST})[\\s-]+free\\b`, "g");
const ALLERGY_WORDS = new RegExp(`\\b(${LIST})[\\s-]+(?:allerg(?:y|ies|ic)|intoleran(?:t|ce))\\b`, "g");
const NO_WORDS = new RegExp(`\\b(?:no|without|free (?:from|of)|allerg(?:ic|y) to|intoleran(?:t|ce) (?:to|of)|avoid(?:ing)?|minus|hold the|can'?t (?:eat|have)|cannot (?:eat|have))\\s+(${LIST})`, "g");
const listed = (list: string) => list.split(/\s*,\s*|\s*&\s*|\s+(?:or|and|nor)\s+/).map((w) => w.replace(/^(?:and|or|no|without)\s+/, "").trim()).filter(Boolean);
/** Ways of eating said some other way: no meat is vegetarian, so no fish either, which errs towards leaving out. */
const SAID_STYLE: [RegExp, FoodStyle][] = [
  [/\b(?:vegan|plant[\s-]based)\b/g, "vegan"],
  [/\b(?:vegetarian|veggie|meat[\s-]?free|meatless|(?:no|without) meat(?: (?:or|and|nor) (?:no )?fish)?|(?:no|without) fish (?:or|and|nor) (?:no )?meat)\b/g, "vegetarian"],
  [/\b(?:pescatarian|pescetarian)\b/g, "pescatarian"],
];
/** What a diagnosis leaves out, and the short ways a packet says it. */
const SAID_AVOID: [RegExp, Allergen[]][] = [
  [/\b(?:coeliacs?|celiacs?|gf)\b/g, [GLUTEN]],
  [/\bdf\b/g, [DAIRY]],
];

/**
 * A search as typed, read for more than words to find. It can say what to leave out: "gluten-free", "no nuts",
 * "without kiwi", "egg and dairy free", "nut allergy", "allergic to sesame", "lactose intolerant", "coeliac". And a
 * way of eating: "vegan", "plant-based", "vegetarian", "meat-free", "pescatarian". What's left is searched for as
 * before. Before "free", "allergy" or "intolerant", only something recognised as one of the 14 is taken, so
 * "free-range eggs" still looks for all three words; after "no" or "without", anything is.
 */
export function readSearch(query: string): Asked {
  let text = plainText(query);
  const avoid: string[] = [];
  let style: FoodStyle | "" = "";
  for (const [said, wanted] of SAID_STYLE) {
    text = text.replace(said, () => {
      // Two styles asked for: the stricter, since only that suits both.
      if (!style || suitsStyle(wanted, style)) style = wanted;
      return " ";
    });
  }
  for (const pattern of [FREE_WORDS, ALLERGY_WORDS]) {
    text = text.replace(pattern, (whole, list: string) => {
      const items = listed(list);
      // Every one has to name an allergen, or the words are left to be looked for: "sugar free", "fat-free yoghurt".
      // Words in front that don't ("thai curry nut-free") stay in the search.
      let from = items.length;
      while (from > 0 && NAMES_AN_ALLERGEN.test(items[from - 1]!)) from--;
      if (from === items.length) return whole;
      avoid.push(...items.slice(from).flatMap(allergensIn));
      return from ? ` ${items.slice(0, from).join(" ")} ` : " ";
    });
  }
  text = text.replace(NO_WORDS, (_, list: string) => {
    for (const item of listed(list)) {
      if (STYLE_WORD[item]) continue;
      avoid.push(...avoidOf(item));
    }
    return " ";
  });
  for (const [said, of] of SAID_AVOID) text = text.replace(said, () => { avoid.push(...of); return " "; });
  // Once something was understood, the words that only joined it to the rest aren't looked for.
  if (avoid.length || style) text = text.replace(/(?:^|\s)(?:and|or|nor|but|plus|&|,)(?=\s|$)/g, " ");
  return { words: text.replace(/\s+/g, " ").trim(), avoid: avoidList(avoid), style };
}

/**
 * Words of a search that name one of the 14 while being looked for: "nuts" finds the recipes with nuts in, which may
 * be the opposite of what was meant. Each comes with what leaving it out would be, for the search to offer.
 */
export function searchedAllergens(words: string): { word: string; avoid: Allergen[] }[] {
  const found: { word: string; avoid: Allergen[] }[] = [];
  for (const m of plainText(words).matchAll(/\b(?:tree[\s-]nuts?|[a-z]+)\b/g)) {
    const word = m[0];
    if (!NAMES_AN_ALLERGEN.test(word) || found.some((f) => f.word === word)) continue;
    const avoid = allergensIn(word);
    if (avoid.length) found.push({ word, avoid });
  }
  return found;
}

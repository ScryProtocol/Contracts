import { plainText } from "./recipe-read.ts";

/**
 * The kind of dish a recipe is, as far as its own name says: a curry, a soup, something in bread, a dessert. Plain module (nothing
 * here runs on import but the tables), so the rules run under node:test and on the screens alike. Like a recipe's food
 * style and its allergens (see ./recipe-read.ts) it's read from the recipe's words each time and stored nowhere, so
 * the cook's own recipes sort themselves the same way the cookbook's do.
 *
 * It's a help in browsing, never a fact about the recipe: a name that says nothing ("Pollo al ajillo") has no kind, and
 * shows under none.
 */
export const DISH_KINDS = ["curry", "pasta", "noodles", "rice", "soup", "stew", "salad", "bake", "bread", "stirfry", "grill", "eggs", "dessert"] as const;
export type DishKind = typeof DISH_KINDS[number];

/** Each kind as the contents name it, to narrow to. */
export const DISH_KIND_LABEL: Record<DishKind, string> = {
  curry: "Curries", pasta: "Pasta", noodles: "Noodles", rice: "Rice & grains", soup: "Soups", stew: "Stews", salad: "Salads", bake: "Bakes & roasts",
  bread: "Wraps & buns", stirfry: "Stir-fries", grill: "Grilled & fried", eggs: "Eggs", dessert: "Desserts",
};

/** The pasta shapes and noodles an ingredient list names, which say what a dish is when its name doesn't ("Cacio e pepe"). */
const PASTA = "pasta|spaghetti|penne|rigatoni|fusilli|linguine|tagliatelle|lasagne|lasagna|macaroni|orzo|farfalle|orecchiette|pappardelle|conchiglie|tortellini|ravioli|gnocchi|bucatini|ditalini|fettuccine|cannelloni";
const NOODLES = "noodles?|udon|ramen|soba|vermicelli";

/**
 * What makes a pie a pudding: the fruit, the chocolate or the syrup it's named for. A dish that's sweet or savoury by
 * what's in it ("tart", "fritters", "crumble") is a dessert where one of these comes straight before it, and nothing
 * else is joined on in front: an "apple tart" and a "pear, apple and blackberry pie" are desserts, and a "leek tart" and
 * a "pork and apple pie" are bakes.
 */
const SWEET = "sweet|apples?|pears?|plums?|peach(?:es)?|apricots?|cherry|cherries|rhubarb|figs?|dates?|quinces?|mango(?:es)?|pineapples?|bananas?|\\w*berry|\\w*berries|blackcurrants?|"
  + "lemons?|limes?|oranges?|passion ?fruit|fruit|raisins?|sultanas?|coconut|chocolate|cocoa|caramel|toffee|treacle|syrup|maple|honey|jam|custard|vanilla|cinnamon|ginger|sugar|"
  + "almonds?|pecans?|walnuts?|hazelnuts?|pistachios?|banoffee|bakewell";
/** A word that may sit between the two: "lemon drizzle traybake", "chocolate chip pancakes", "banana cream pie". */
const SWEET_MIDDLE = "drizzle|chip|cream|curd|sponge|fudge|crumble|caramel|custard|meringue|sugar";
const SWEET_DISH = "pies?|tarts?|tartlets?|galettes?|crumbles?|cobblers?|strudels?|pancakes?|crepes?|fritters?|dumplings?|turnovers?|buns?|rolls?|bread|loaf|loaves|bars?|squares?|slices?|traybakes?|souffles?|truffles?|pots?|flans?";
/** Joined to something before it, the sweet thing is only part of the dish: the apple of a "pork and apple pie". */
const NOT_JOINED = "(?<!(?:,|\\band|&) )";
const SWEET_NAMED = `${NOT_JOINED}(?:${SWEET})(?:(?:,| and| &) (?:${SWEET}))*(?: (?:${SWEET_MIDDLE}))? (?:${SWEET_DISH})`;
/** Fruit as a pudding serves it: "baked apples", "poached pears", "grilled pineapple". */
const FRUIT = "apples?|pears?|plums?|peach(?:es)?|apricots?|cherries|rhubarb|figs?|quinces?|pineapple|bananas?|strawberries|oranges?|nectarines?|fruit";
/**
 * What a cake, a pudding or a mousse is made of when it's dinner: "potato cake", "steak and kidney pudding", "salmon
 * mousse". More than one cake is dinner as often as not ("crab and dill cakes"), so several are a dessert only where
 * they're named for something sweet, or are one of the sweet ones everyone knows.
 */
const NOT_CAKE = "fish|crab|salmon|trout|tuna|cod|haddock|prawn|shrimp|lobster|corn|sweetcorn|potato|rice|noodle|lentil|bean|chickpea|vegetable|veg|turnip|radish|risotto|quinoa|spinach|leek|savoury|johnny|griddle|hoe|oat";
const SWEET_CAKES = `${SWEET}|welsh|rock|fairy|eccles|tea|butterfly|lava|queen|sponge|mug|fudge|butter|carrot|coffee|christmas|birthday`;
const NOT_PUDDING = "yorkshire|black|white|pease|kidney|steak|suet|savoury|corn|cheese|ale|mushroom|onion|bacon|beef|chicken|lamb|pork|game|leek|vegetable|meat|sausage|fish";
const NOT_MOUSSE = "salmon|trout|mackerel|tuna|fish|crab|prawn|liver|ham|bacon|avocado|cheese|beetroot|pea";
const NOT_TATIN = "shallot|onion|tomato|beetroot|chicory|leek|carrot|fennel";

/**
 * The words that say each kind, in a dish's name. Where a name has several, the last one said is the dish and the ones
 * before describe it: a "prawn noodle salad" is a salad, "egg fried rice" is rice and a "chicken tikka traybake" a bake.
 */
const SAYS: Record<DishKind, string> = {
  curry: "curry|curries|dal|dhal|daal|masala|korma|tikka|saag|palak|rogan josh|jalfrezi|vindaloo|bhuna|madras|dhansak|makhani|massaman|panang|penang|rendang|wot|butter chicken",
  pasta: `${PASTA}|carbonara|bolognese|ragu|puttanesca|cacio e pepe|mac and cheese|spatzle|kasespatzle|spaetzle`,
  noodles: `${NOODLES}|pad thai|pad see ew|chow mein|lo mein|pho|laksa|japchae|yakisoba|dan dan|bun cha|mee goreng`,
  rice: "rice|risotto|paella|pilaf|pilau|pulao|biryani|jollof|kedgeree|bibimbap|jambalaya|spanakorizo|mujadara|mujaddara|arroz|nasi goreng|koshari|kushari|donburi|oyakodon|chaufa|plov|khichdi|couscous|buckwheat|bulgur|quinoa|polenta|freekeh|pearl barley|(?:rice|poke|burrito|grain) bowls?",
  soup: "soups?|broth|chowder|bisque|minestrone|harira|borscht|gazpacho|salmorejo|fasolada|tom yum|tom kha|pistou|lohikeitto|congee|lablabi|pozole|ribollita|avgolemono|shorba|chorba",
  // A chilli is a stew where it's the dish ("Black bean chilli", "Chilli con carne"), and a seasoning anywhere else.
  stew: "stews?|casseroles?|chill?i(?= (?:con|sin|non) carne|$)|tagine|tajine|goulash|gulasch|cacciatore|coq au vin|ratatouille|gumbo|hot ?pot|bourguignon|braise|braised|feijoada|paprikash|bigos|lobio|stroganoff|adobo|ropa vieja|picadillo|moqueca|ragout|daube|pisto|chakhokhbili|cassoulet|etouffee|tinga|yassa|maharagwe|garbanzos|ful medames",
  salad: "salads?|slaw|coleslaw|nicoise|fattoush|tabbouleh|tabouleh|panzanella|gado[\\s-]gado|larb|laab|solterito|caprese|som tam",
  bake: "pies?|bakes?|baked|gratin|tray ?bakes?|roasts?|roasted|enchiladas|moussaka|parmigiana|tarts?|tartiflette|quiche|crumble|pastel|bobotie|spanakopita|briam|stuffed|cobbler|toad in the hole|plaki|dauphinois|golabki|pastitsio|cauliflower cheese",
  bread: "tacos?|fajitas|burritos?|quesadillas?|wraps?|sandwich(?:es)?|(?:cheese|ham)?burgers?|flatbreads?|pizzas?|shawarma|falafel|pittas?|tostadas?|arepas?|banh mi|sloppy joes?|melts?|toasties?|toast|smorrebrod|hot dogs?|buns?|gyros?|doner|sliders|bao|calzone|tartines?|empanadas?|pasty|pasties",
  stirfry: "stir[\\s-]?fry|stir[\\s-]?fries|stir[\\s-]?fried|kung pao|mapo|bulgogi|saltado|chop suey|sweet and sour|pad kra ?pao|thai basil",
  grill: "grilled|griddled|chargrilled|barbecued?|bbq|skewers?|kebabs?|kofta|kofte|kefta|souvlaki|satay|schnitzel|fritters?|fish ?cakes?|steaks?|chops|jerk|teriyaki|katsu|tempura|fried chicken|pan[\\s-]fried|seared|cutlets?|escalopes?|yakitori|tandoori|patties|latkes?|rosti|okonomiyaki|pancakes?|meatballs?|piri[\\s-]piri|blackened|milanesa|croquettes?",
  eggs: "shakshuka|omelettes?|omelets?|frittata|tortilla espanola|spanish tortilla|huevos|eggs?|menemen|ojja",
  // Last of the kinds, as it's last at the table. What's named for something sweet is read first, so a "custard tart" is
  // read whole before its custard is. A flan is a dessert where it's named for something sweet, or for where it's from.
  dessert: [
    SWEET_NAMED,
    `${NOT_JOINED}(?:baked|roasted|poached|stewed|grilled|griddled|caramelised|caramelized|fried) (?:${FRUIT})|fruit salad|bananas? foster|strawberries and cream`,
    "desserts?|cheesecakes?|cupcakes?|shortcakes?|brownies?|blondies?|cookies?|biscotti|shortbread|flapjacks?|gingerbread|parkin|doughnuts?|donuts?|beignets?|churros|bunuelos|sopapillas|sponges?",
    `(?<!\\b(?:${NOT_CAKE}) )cake|(?:${SWEET_CAKES}) cakes|(?<!\\b(?:${NOT_PUDDING}) )puddings?|(?<!\\b(?:${NOT_MOUSSE}) )(?:mousses?|parfaits?)`,
    "trifles?|pavlovas?|meringues?(?: pies?)?|eton mess|fools?|possets?|syllabubs?|jelly|jellies|custards?|compotes?|fudge|roly[\\s-]poly|spotted dick|(?<!\\b(?:beef|lamb|pork|steak|meat) )mince pies|pumpkin pies?|whoopie pies?|toffee apples?|baked alaska",
    "ice[\\s-]?creams?(?: sandwich(?:es)?)?|gelato|sorbets?|sundaes?|semifreddo|granita|kulfi|affogato|banana splits?|peach melba|s'?mores",
    `tiramisu|panna cotta|zabaglione|cannoli|torta caprese|crostata|budino|creme brulee|creme caramel|crema catalana|clafoutis|profiteroles?|eclairs?|madeleines?|macarons?|macaroons?|(?<!\\b(?:${NOT_TATIN}) )tarte tatin|(?<!\\b(?:${NOT_TATIN}|tarte) )tatin|tarte au citron|pots? de creme|crepes suzette|apfelstrudel|kaiserschmarrn`,
    "baklava|halva|halvas|halwa|knafeh|kunafa|kanafeh|basbousa|revani|muhallebi|mahalabia|malabi|maamoul|um+ ali|om ali|loukoumades|galaktoboureko|rizogalo|portokalopita|ghriba|malva|koeksisters?|puff[\\s-]puff",
    "kheer|payasam|gulab jamun|jalebi|rasmalai|ras malai|shrikhand|ladoos?|laddus?|barfi|burfi|mochi|daifuku|dorayaki|purin|hotteok|bingsu|tangyuan|egg tarts?|pasteis de nata|pastel de nata|milk tarts?|melktert|(?:mango|coconut) sticky rice|che chuoi|pisang goreng|turon|halo[\\s-]halo|bibingka|cendol|kuih|kueh",
    "arroz con leche|tres leches|dulce de leche|brigadeiros?|alfajores|torrijas|natillas|leche frita|tarta de \\w+|(?:leche|mexican|spanish|cuban|filipino|coffee|classic|creamy) flan|flan (?:de \\w+|napolitano|mexicano|casero)|^flans?$",
    "kladdkaka|risalamande|stroopwafels?|poffertjes|appeltaart|kisiel|sernik|syrniki|medovik|paczki|papanasi",
  ].join("|"),
};
const KIND_WORDS = DISH_KINDS.map((kind) => [kind, new RegExp(`\\b(?:${SAYS[kind]})\\b`, "g")] as const);
/** Where a name stops naming the dish and starts saying what comes with it: "… with rice and peas", "… (lobio)", "… on toast". */
const ASIDE = /\s+(?:with|on|over|in|for)\s+|\s*[,(:]\s*/;

/** Where a name turns to what the dish comes with, as against another name for it in brackets. */
const SIDE = /\s+(?:with|on|over|in|for)\s+/;

/**
 * The kind whose word is said last in `text`, the longer where two end together ("tortilla española" over nothing,
 * "katsu curry" over "katsu", "banana fritters" over "fritters"). `not`: a kind to read past.
 */
function lastSaid(text: string, not?: DishKind): DishKind | "" {
  let best: { kind: DishKind; end: number; length: number } | undefined;
  for (const [kind, pattern] of KIND_WORDS) {
    if (kind === not) continue;
    for (const m of text.matchAll(pattern)) {
      const end = m.index + m[0].length;
      if (!best || end > best.end || (end === best.end && m[0].length > best.length)) best = { kind, end, length: m[0].length };
    }
  }
  return best?.kind ?? "";
}

/** What a recipe needs for its kind to be read: its name, and its ingredients' names. A saved recipe's summary is one. */
export type Named = { name: string; items: readonly string[] };

const kinds = new WeakMap<Named, DishKind | "">();
const PASTA_ITEM = new RegExp(`\\b(?:${PASTA})\\b`);
// Rice noodles and all: here it's the dish that's being named, not what it's made of.
const NOODLE_ITEM = new RegExp(`\\b(?:${NOODLES})\\b`);

/**
 * The kind of dish a recipe is, or "" where its words don't say. Its name is read first, the dish before anything it
 * comes with ("Jerk chicken with rice and peas" is the chicken); then what it comes with, which is never what makes a
 * dessert of it; and a name that says nothing is pasta or noodles where the ingredients have some. Read once per
 * recipe: asking again for the same one costs nothing.
 */
export function dishKind(r: Named): DishKind | "" {
  const known = kinds.get(r);
  if (known !== undefined) return known;
  const name = plainText(r.name).replace(/\s+/g, " ").trim();
  const cut = ASIDE.exec(name);
  const dish = cut ? name.slice(0, cut.index) : name;
  let kind = lastSaid(dish);
  if (!kind && cut) {
    kind = lastSaid(name);
    // A dessert is the dish or its other name, never what dinner comes with: "duck breast with cherry compote" is no pudding.
    if (kind === "dessert" && lastSaid(name.split(SIDE)[0]!) !== "dessert") kind = lastSaid(name, "dessert");
  }
  if (!kind) {
    const items = plainText(r.items.join("\n"));
    kind = PASTA_ITEM.test(items) ? "pasta" : NOODLE_ITEM.test(items) ? "noodles" : "";
  }
  kinds.set(r, kind);
  return kind;
}

/** The kinds a book has any of, in the order of DISH_KINDS, each with how many: what its contents offer to narrow to. */
export function kindsIn(list: readonly Named[]): { kind: DishKind; count: number }[] {
  const counts = new Map<DishKind, number>();
  for (const r of list) {
    const kind = dishKind(r);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return DISH_KINDS.filter((k) => counts.has(k)).map((kind) => ({ kind, count: counts.get(kind)! }));
}

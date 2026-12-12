import test from "node:test";
import assert from "node:assert/strict";
import { DISH_KINDS, DISH_KIND_LABEL, dishKind, kindsIn } from "../app/lib/recipe-kind.ts";

// The kind of dish a recipe is, read from its own name (app/lib/recipe-kind.ts): what the contents offer to narrow to,
// what a search for "soup" finds, and what each recipe's tile draws. It's read, never stored, so the cook's own
// recipes sort themselves as the cookbook's do.

const kind = (name, items = []) => dishKind({ name, items });

test("a name says what the dish is, in a word or in the dish's own name", () => {
  for (const [name, is] of [
    ["Thai green vegetable curry", "curry"], ["Tarka dal", "curry"], ["Chana masala", "curry"], ["Butter chicken", "curry"], ["Lamb rogan josh", "curry"],
    ["Spaghetti alla puttanesca", "pasta"], ["Macaroni cheese", "pasta"], ["Tagliatelle bolognese", "pasta"],
    ["Prawn pad Thai", "noodles"], ["Vegetable yaki udon", "noodles"], ["Tofu miso ramen", "noodles"], ["Malaysian prawn laksa", "noodles"],
    ["Mushroom risotto", "rice"], ["Seafood paella", "rice"], ["Bibimbap", "rice"], ["Kedgeree", "rice"], ["Mujadara", "rice"],
    ["French onion soup", "soup"], ["Minestrone", "soup"], ["New England fish chowder", "soup"],
    ["Hungarian beef goulash", "stew"], ["Coq au vin", "stew"], ["Ratatouille", "stew"], ["Filipino chicken adobo", "stew"],
    ["Salade niçoise", "salad"], ["Panzanella", "salad"], ["Red cabbage slaw", "salad"],
    ["Cottage pie", "bake"], ["Moussaka", "bake"], ["Leek and Gruyère tart", "bake"], ["Cheese and bean enchiladas", "bake"], ["Stuffed peppers", "bake"],
    ["Fish tacos", "bread"], ["Chicken fajitas", "bread"], ["Smash cheeseburgers", "bread"], ["Tuna melt", "bread"],
    ["Kung pao chicken", "stirfry"], ["Thai basil chicken", "stirfry"], ["Beef bulgogi", "stirfry"], ["Broccoli stir fry", "stirfry"],
    ["Salmon teriyaki", "grill"], ["Chicken schnitzel", "grill"], ["Halloumi skewers", "grill"], ["Courgette fritters", "grill"],
    ["Shakshuka", "eggs"], ["Tortilla española", "eggs"], ["Huevos rancheros", "eggs"], ["Herb omelette", "eggs"],
  ]) assert.equal(kind(name), is, name);
  // Every kind has a name of its own to be offered under.
  assert.deepEqual(Object.keys(DISH_KIND_LABEL), [...DISH_KINDS]);
});

test("where a name has several, the last one said is the dish and the ones before describe it", () => {
  assert.equal(kind("Prawn noodle salad"), "salad");
  assert.equal(kind("Chicken noodle soup"), "soup");
  assert.equal(kind("Egg fried rice"), "rice");
  assert.equal(kind("Chicken tikka traybake"), "bake");
  assert.equal(kind("Chicken katsu curry"), "curry");
  assert.equal(kind("Roasted tomato soup"), "soup");
  assert.equal(kind("Tortilla soup"), "soup");
  assert.equal(kind("Singapore-style rice noodles"), "noodles");
  assert.equal(kind("Tomato and egg stir-fry"), "stirfry");
  assert.equal(kind("Teriyaki salmon rice bowl"), "rice");
});

test("the dish is read before what it comes with, and what it comes with only when the dish says nothing", () => {
  assert.equal(kind("Jerk chicken with rice and peas"), "grill");
  assert.equal(kind("Groundnut stew with sweet potato"), "stew");
  assert.equal(kind("Harissa-grilled mackerel with couscous and carrot salad"), "grill");
  assert.equal(kind("Chicken shawarma with garlic yoghurt"), "bread");
  assert.equal(kind("Aloo gobi (potato and cauliflower curry)"), "curry");
  assert.equal(kind("Georgian bean stew with walnuts (lobio)"), "stew");
  assert.equal(kind("Egyptian lentils, rice and pasta with crispy onions (koshari)"), "rice");
  assert.equal(kind("Caribbean pepper prawns with coconut rice"), "rice");
  assert.equal(kind("Mushrooms on toast"), "bread");
  assert.equal(kind("Toad in the hole"), "bake");
});

test("a chilli is a stew where it's the dish, and a seasoning anywhere else", () => {
  assert.equal(kind("Black bean chilli"), "stew");
  assert.equal(kind("Chilli con carne"), "stew");
  assert.equal(kind("Cornbread-topped bean chilli"), "stew");
  assert.equal(kind("Sweet chilli salmon"), "");
  assert.equal(kind("Chilli garlic prawns"), "");
});

test("a name that says nothing is pasta or noodles where the ingredients have some, and no kind at all otherwise", () => {
  assert.equal(kind("Cacio e pepe", ["spaghetti", "pecorino, finely grated"]), "pasta");
  assert.equal(kind("Weeknight sesame bowl", ["dried rice vermicelli", "tahini"]), "noodles");
  assert.equal(kind("Pollo al ajillo", ["chicken thighs", "garlic"]), "");
  assert.equal(kind("Sausages and mash with onion gravy"), "");
  // Accents, capitals and odd spacing don't change what a name says.
  assert.equal(kind("  SALADE   NIÇOISE "), "salad");
  assert.equal(kind("Polish stuffed cabbage rolls (gołąbki)"), "bake");
  assert.equal(kind(""), "");
});

test("a dessert says so in a word of its own, or in the sweet thing it's named for", () => {
  for (const name of [
    "Tiramisu", "Sticky toffee pudding", "Lemon drizzle cake", "Basque cheesecake", "Chocolate brownies", "Chocolate chip cookies", "Crème brûlée", "Eton mess",
    "Gooseberry fool", "Raspberry sorbet", "Vanilla ice cream", "Walnut baklava", "Carrot halwa (gajar ka halwa)", "Japanese custard pudding (purin)",
    "Mexican rice pudding (arroz con leche)", "Rose water milk pudding (muhallebi)", "Swedish sticky chocolate cake (kladdkaka)", "Churros", "Pastéis de nata",
    "Vietnamese banana and coconut pudding (chè chuối)", "Greek semolina halva with almonds", "Lemon posset with shortbread", "Strawberry shortcake", "Welsh cakes",
  ]) assert.equal(kind(name), "dessert", name);
  // What's sweet or savoury by what's in it is a dessert where it's named for something sweet, and what it was before where it isn't.
  for (const [name, is] of [
    ["Apple pie", "dessert"], ["Cottage pie", "bake"], ["Treacle tart", "dessert"], ["Leek and Gruyère tart", "bake"], ["Apple and blackberry crumble", "dessert"],
    ["Fish crumble", "bake"], ["Peach cobbler", "dessert"], ["Beef cobbler", "bake"], ["Jamaican banana fritters", "dessert"], ["Courgette fritters", "grill"],
    ["Banana pancakes", "dessert"], ["Potato pancakes", "grill"], ["Cinnamon buns", "dessert"], ["Pulled pork buns", "bread"], ["Banana bread", "dessert"],
    ["Lemon meringue pie", "dessert"], ["Hong Kong egg tarts", "dessert"], ["Caramel flan", "dessert"], ["Flan", "dessert"], ["Chocolate pots", "dessert"],
  ]) assert.equal(kind(name), is, name);
  // The longer name wins where two end together: the rice of a sticky rice pudding, the salad of a fruit salad.
  assert.equal(kind("Mango sticky rice"), "dessert");
  assert.equal(kind("Moroccan orange and date fruit salad"), "dessert");
  assert.equal(kind("Orange and fennel salad"), "salad");
  assert.equal(kind("Apple tarte tatin"), "dessert");
  // Fruit as a pudding serves it.
  assert.equal(kind("Baked apples with walnuts and honey"), "dessert");
  assert.equal(kind("Poached pears"), "dessert");
  assert.equal(kind("Grilled pineapple"), "dessert");
  assert.equal(kind("Grilled peach salad"), "salad");
});

test("a cake, a pudding or a mousse made of dinner is no dessert, and nor is the sweet thing dinner comes with", () => {
  for (const [name, is] of [
    ["Thai fish cakes", "grill"], ["Crab cakes", ""], ["Salmon and dill cakes", ""], ["Potato cake", ""], ["Venezuelan corn cakes (arepas) with black beans and plantain", "bread"],
    ["Yorkshire pudding", ""], ["Mushroom and ale pudding", ""], ["Black pudding hash", ""], ["Smoked salmon mousse", ""], ["Chicken liver parfait", ""],
    ["Cheese and onion flan", ""], ["Shallot tarte tatin", ""], ["Mushroom strudel", ""], ["Sausage rolls", ""], ["Sweet potato pie", "bake"], ["Sweet and sour pork", "stirfry"],
  ]) assert.equal(kind(name), is, name);
  // Joined to something before it, the sweet thing is only part of the dish.
  assert.equal(kind("Pork and apple pie"), "bake");
  assert.equal(kind("Goat’s cheese, fig and walnut tart"), "bake");
  assert.equal(kind("Bacon and maple pancakes"), "grill");
  assert.equal(kind("Pear, apple and blackberry pie"), "dessert");
  // What a dish comes with can say it's rice or a salad, and never that it's a dessert; another name for it, in brackets, can.
  assert.equal(kind("Pork belly with apple compote"), "");
  assert.equal(kind("Duck breast with cherry compote"), "");
  assert.equal(kind("Pork belly with rice and apple compote"), "rice");
  assert.equal(kind("Roast pork with baked apples"), "bake");
  assert.equal(kind("Sago gula melaka (sago pudding) with palm sugar syrup"), "dessert");
  assert.equal(kind("Apple crumble with custard"), "dessert");
});

test("a book's kinds are the ones it has any of, in one order, each with how many", () => {
  const book = ["Tarka dal", "Fish pie", "Lemon pasta", "Thai red curry", "Pollo al ajillo", "Cottage pie", "Chicken pie"].map((name) => ({ name, items: [] }));
  assert.deepEqual(kindsIn(book), [{ kind: "curry", count: 2 }, { kind: "pasta", count: 1 }, { kind: "bake", count: 3 }]);
  assert.deepEqual(kindsIn([]), []);
  // Asked twice of the same recipe, it's read once: the answer is the same either way.
  assert.equal(dishKind(book[0]), dishKind(book[0]));
});

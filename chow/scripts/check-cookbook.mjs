// Checks one file of the chow cookbook while it's being written, by the same rules tests/cookbook.test.mjs holds the
// whole cookbook to (tests/cookbook-rules.mjs): every recipe fit to print, the file's spread, and no name that another
// file already has.
//
//   node scripts/check-cookbook.mjs north          # app/lib/cookbook/north.ts
//   node scripts/check-cookbook.mjs                # every file there is
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PARTS, partProblems, problems } from "../tests/cookbook-rules.mjs";

const file = (part) => new URL(`../app/lib/cookbook/${part}.ts`, import.meta.url);
const load = async (part) => (await import(file(part).href)).RECIPES;
const key = (name) => name.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const asked = process.argv.slice(2).map((a) => a.replace(/^.*\//, "").replace(/\.ts$/, ""));
const unknown = asked.filter((p) => !PARTS[p]);
if (unknown.length) {
  console.error(`Not a file of the cookbook: ${unknown.join(", ")}. The files are: ${Object.keys(PARTS).join(", ")}.`);
  process.exit(2);
}
const written = Object.keys(PARTS).filter((p) => existsSync(fileURLToPath(file(p))));
const checking = asked.length ? asked : written;

// Every name already in the cookbook, and the file it's in.
const taken = new Map();
const books = new Map();
for (const part of new Set([...written, ...checking])) {
  try {
    books.set(part, await load(part));
  } catch (e) {
    if (checking.includes(part)) { console.error(`${part}: couldn't be read: ${e.message}`); process.exit(1); }
  }
}
let wrong = 0;
for (const part of checking) {
  const recipes = books.get(part) ?? [];
  const found = [...recipes.flatMap(problems), ...partProblems(part, recipes)];
  for (const e of recipes) {
    const k = key(e.recipe?.name ?? "");
    if (taken.has(k)) found.push(`${e.recipe.name}: ${taken.get(k)} already has a recipe of this name`);
  }
  for (const [other, list] of books) {
    if (other === part || checking.includes(other)) continue;
    for (const e of list) if (recipes.some((r) => key(r.recipe?.name ?? "") === key(e.recipe.name))) found.push(`${e.recipe.name}: ${other} already has a recipe of this name`);
  }
  for (const e of recipes) taken.set(key(e.recipe?.name ?? ""), part);
  wrong += found.length;
  console.log(found.length ? `${part}: ${found.length} to fix\n${found.map((f) => `  - ${f}`).join("\n")}` : `${part}: ${recipes.length} recipes, all fit to print`);
}
process.exit(wrong ? 1 : 0);

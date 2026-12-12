import type { CookbookEntry } from "./entry.ts";
import { RECIPES as EUROPE } from "./europe.ts";
import { RECIPES as EUROPE_SECONDS } from "./europe-seconds.ts";
import { RECIPES as ASIA } from "./asia.ts";
import { RECIPES as ASIA_SECONDS } from "./asia-seconds.ts";
import { RECIPES as WORLD } from "./world.ts";
import { RECIPES as WORLD_SECONDS } from "./world-seconds.ts";
import { RECIPES as NORTH } from "./north.ts";
import { RECIPES as AMERICAS } from "./americas.ts";
import { RECIPES as AFRICA_ASIA } from "./africa-asia.ts";
import { RECIPES as DESSERTS } from "./desserts.ts";

/**
 * Every recipe of the chow cookbook, as written: nine files of sixteen dinners, each a few chapters, and one of
 * desserts, one to every chapter (tests/cookbook-rules.mjs says which). Fetched only when the cookbook is opened (see
 * loadCookbook in ../cookbook.ts).
 */
export const ENTRIES: CookbookEntry[] = [...EUROPE, ...EUROPE_SECONDS, ...ASIA, ...ASIA_SECONDS, ...WORLD, ...WORLD_SECONDS, ...NORTH, ...AMERICAS, ...AFRICA_ASIA, ...DESSERTS];

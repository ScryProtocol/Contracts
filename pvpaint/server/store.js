import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { INITIAL_MMR } from "./mmr.js";

const EMPTY = () => ({ users: {}, tokens: {}, matches: [] });

function migrateUser(user) {
  if (!Number.isFinite(user.drawerMmr)) {
    user.drawerMmr = Number.isFinite(user.drawerElo) ? user.drawerElo : INITIAL_MMR;
  }
  if (!Number.isFinite(user.criticMmr)) {
    user.criticMmr = Number.isFinite(user.criticElo) ? user.criticElo : INITIAL_MMR;
  }
  user.drawerMatches = Number.isFinite(user.drawerMatches) ? user.drawerMatches : 0;
  user.drawerWins = Number.isFinite(user.drawerWins) ? user.drawerWins : 0;
  user.criticMatches = Number.isFinite(user.criticMatches) ? user.criticMatches : 0;
  delete user.drawerElo;
  delete user.criticElo;
}

export function createStore(filePath) {
  let data = EMPTY();
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8"));
    data = { ...EMPTY(), ...raw };
    for (const user of Object.values(data.users)) migrateUser(user);
  } catch {
    /* missing or corrupt -> fresh */
  }

  let timer = null;

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    mkdirSync(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, filePath);
  }

  function save() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, 250);
    timer.unref?.();
  }

  function addMatch(summary) {
    data.matches.unshift(summary);
    if (data.matches.length > 100) data.matches.length = 100;
    save();
  }

  return { data, save, flush, addMatch };
}

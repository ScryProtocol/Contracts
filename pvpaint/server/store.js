import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const EMPTY = () => ({ users: {}, tokens: {}, matches: [] });

export function createStore(filePath) {
  let data = EMPTY();
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8"));
    data = { ...EMPTY(), ...raw };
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

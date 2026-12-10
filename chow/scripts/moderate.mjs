// The operator's tool: what people have reported, and what to do about it (see app/lib/moderation.ts). It asks the
// running server, on this machine, through a door only it can open (POST /api/moderation): the key is in the database
// (operator_key), made by the server the first time anyone knocks, and read here straight off the database file.
// Whoever can read that file runs this deployment, so there is nothing to set. Only reading is done to the file,
// which is safe while the server runs (as the nightly backup does); every change is the server's own to make.
//
//   node scripts/moderate.mjs                                    # the reports still open, oldest first
//   node scripts/moderate.mjs list --all                         # and the ones dealt with in the last 90 days
//   node scripts/moderate.mjs show 3f9a1c2b                      # one report: what it is about as that stands now, and what can be done
//   node scripts/moderate.mjs delete-message <message id>        # out of its group's chat, for everyone
//   node scripts/moderate.mjs unlist <group id>                  # off the map, and held off: its hosts can't list it again
//   node scripts/moderate.mjs relist <group id>                  # lifts that hold; its hosts list it again themselves
//   node scripts/moderate.mjs remove-household <group id> <account id>   # out of that group, what was owed with them written off
//   node scripts/moderate.mjs dismiss 3f9a1c2b                   # looked at, nothing to do
//
// Deleting a message, unlisting a group and removing a household each close every open report about it. A report is
// named by its id or the first few characters of it.
//
// Flags, or the same in the environment, as scripts/serve.mjs takes them: --port (CHOW_PORT, 8787), --host (CHOW_HOST),
// --data (CHOW_DATA, .wrangler/state). On the server: --port 8792 --data /var/lib/chow, as the user the database
// belongs to. --url says where the server answers when that isn't http://<host>:<port> (a path prefix, say); --key
// gives the key itself, where there is no database file to read (Cloudflare D1: SELECT key FROM operator_key);
// --json prints the server's answer as it came.
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { databaseFile } from "./backup.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const USAGE = `usage: node scripts/moderate.mjs [list [--all] | show <report> | dismiss <report> | delete-message <message id>
       | unlist <group id> | relist <group id> | remove-household <group id> <account id>]
       [--port 8787] [--host 127.0.0.1] [--data .wrangler/state] [--url http://…] [--key …] [--json]`;
/** The flags that take a value; everything else on the line is the command and what it names. */
const VALUED = ["--port", "--host", "--data", "--url", "--key"];

/** A wrong command line: said with the usage, and nothing is asked of the server. */
class Usage extends Error {}

/** The command line as a command, what it names, and its flags. */
function read(argv) {
  const words = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUED.includes(a)) {
      if (argv[i + 1] === undefined) throw new Usage(`${a} needs a value.`);
      flags[a.slice(2)] = argv[++i];
    } else if (a === "--all" || a === "--json") flags[a.slice(2)] = true;
    else if (a.startsWith("--")) throw new Usage(`${a} isn’t a flag this takes.`);
    else words.push(a);
  }
  return { command: words[0] ?? "list", named: words.slice(1), flags };
}

/** What the door is asked for a command, or a Usage error saying what the command needs. */
function request(command, named, flags) {
  const need = (count, what) => { if (named.length !== count) throw new Usage(`${command} takes ${what}.`); };
  switch (command) {
    case "list": need(0, "nothing after it"); return { action: "list", ...(flags.all ? { all: true } : {}) };
    case "show": need(1, "a report’s id"); return { action: "show", report: named[0] };
    case "dismiss": need(1, "a report’s id"); return { action: "dismiss", report: named[0] };
    case "delete-message": need(1, "a message’s id"); return { action: "message.delete", messageId: named[0] };
    case "unlist": need(1, "a group’s id"); return { action: "group.unlist", groupId: named[0] };
    case "relist": need(1, "a group’s id"); return { action: "group.relist", groupId: named[0] };
    case "remove-household": need(2, "a group’s id, then the household’s account id"); return { action: "household.remove", groupId: named[0], userId: named[1] };
    default: throw new Usage(`${command} isn’t something this does.`);
  }
}

/** The operator's key as the database under `dataDir` has it, or null when the server hasn't made one yet. Read-only. */
export function storedKey(dataDir) {
  const db = new DatabaseSync(databaseFile(dataDir), { readOnly: true });
  try {
    const made = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='operator_key'").get();
    if (!made) throw new Error("This database hasn’t had the 0013_reports migration yet. Start the server once on this build: it applies it as it starts.");
    return db.prepare("SELECT key FROM operator_key WHERE id=1").get()?.key ?? null;
  } finally { db.close(); }
}

/* ---------- saying what came back ---------- */

const plural = (n, one) => `${n} ${n === 1 ? one : one + "s"}`;
function ago(at, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60000));
  if (m < 2) return "just now";
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} h ago` : `${plural(Math.round(h / 24), "day")} ago`;
}
/** Somebody's words on one line, in quotes, however they broke them up. */
const quoted = (text) => `“${String(text).replace(/\s+/g, " ").trim()}”`;
/** What a report is about, in a line: the group, and whose household or which message. */
function aboutLine(r) {
  const group = r.about.group || r.groupId;
  if (r.kind === "message") return `${group} · ${r.about.name || "someone"} said ${quoted(r.about.text ?? "")}`;
  if (r.kind === "member") return `${group} · the household ${r.about.name || r.targetId}`;
  return `${group} · the group itself`;
}
const state = (r) => (r.resolved ? `closed ${ago(r.resolved)}: ${r.outcome}` : "open");

function sayList({ reports }, all) {
  if (!reports.length) return [all ? "No reports." : "No open reports."];
  const open = reports.filter((r) => !r.resolved).length;
  const lines = [all ? `${plural(reports.length, "report")}, ${open} of them open, oldest first.` : `${plural(open, "open report")}, oldest first.`];
  for (const r of reports) {
    lines.push("", `${r.id.slice(0, 8)}  ${r.kind.padEnd(7)}  ${r.reason.padEnd(6)}  ${ago(r.at)}${r.resolved ? `  (${state(r)})` : ""}`, `          ${aboutLine(r)}`);
    if (r.note) lines.push(`          note: ${quoted(r.note)}`);
  }
  lines.push("", "Look at one with: node scripts/moderate.mjs show <the first characters of its id>");
  return lines;
}

function sayShow({ report: r }) {
  const now = r.now, g = now.group, h = now.household;
  const lines = [
    `Report ${r.id}  (${state(r)})`,
    `  ${r.kind}, ${r.reason}, ${ago(r.at)}`,
    `  reported by ${r.reporter ? `${r.reporter}${now.reporterEmail ? ` <${now.reporterEmail}>` : ""}` : "an account since deleted"}`,
    ...(r.note ? [`  note: ${quoted(r.note)}`] : []),
    "",
    `  ${aboutLine(r)}`,
    ...(r.kind === "message" && r.about.at ? [`  said ${ago(r.about.at)}; ${now.message ? "the message is still there" : "the message has gone"} (${r.targetId})`] : []),
    // A food safety report on a California home kitchen: what its health agency is owed after three in a year (app/lib/moderation.ts).
    ...(r.reason === "food_safety" ? [`  home kitchen permit: ${r.about.permit ? `#${r.about.permit}${r.about.agency ? `, ${r.about.agency}` : ""}` : "none posted"}`] : []),
    "",
    g ? `  The group now: ${g.name} (${r.groupId}), around ${g.area}, ${plural(g.households, "household")}, ${g.closed ? "closed" : g.listed ? "on the map" : g.held ? "held off the map" : "invite only"}`
      : `  The group (${r.groupId}) has gone.`,
    ...(g?.description ? [`    ${quoted(g.description)}`] : []),
  ];
  if (h) {
    lines.push(`  The household now: ${h.name ?? "no household saved"} (${h.id})${h.email ? ` <${h.email}>` : ", account deleted"}, ${h.inGroup ? (h.owner ? "owns the group" : "in the group") : "not in the group"}`);
    for (const d of h.diners) lines.push(`    ${d.name}${d.diet ? `: ${quoted(d.diet)}` : ""}`);
    if (h.payNote) lines.push(`    how to pay them: ${quoted(h.payNote)}`);
  }
  if (now.others) lines.push(`  ${plural(now.others, "other open report")} about the same thing.`);
  if (r.resolved) return lines;
  lines.push("", "What can be done (each closes the reports about it):");
  if (r.kind === "message" && now.message) lines.push(`  node scripts/moderate.mjs delete-message ${r.targetId}`);
  if (h?.inGroup && !h.owner) lines.push(`  node scripts/moderate.mjs remove-household ${r.groupId} ${h.id}`);
  if (g && !g.closed && !g.held) lines.push(`  node scripts/moderate.mjs unlist ${r.groupId}`);
  lines.push(`  node scripts/moderate.mjs dismiss ${r.id.slice(0, 8)}        # nothing to do`);
  return lines;
}

/** What the server did, in a sentence. */
function sayDone(action, a) {
  const closed = a.resolved ? ` ${plural(a.resolved, "open report")} about it closed.` : "";
  switch (action) {
    case "dismiss": return [`Dismissed ${a.report.id.slice(0, 8)}: closed, with nothing done.`];
    case "message.delete": return [a.deleted ? `Message deleted from its group’s chat.${closed}` : `That message had gone already.${closed}`];
    case "group.unlist": return [`${a.name} is off the map and held off: its hosts can’t list it again until you relist it.${closed}`];
    case "group.relist": return [a.held ? `The hold on ${a.name} is lifted. It stays off the map until one of its hosts lists it again.` : `${a.name} wasn’t held off the map: nothing changed.`];
    case "household.remove": return [`${a.name || "That household"} is out of ${a.group}, told so by chow, with what was owed with them on it written off.${closed}`];
    default: return [JSON.stringify(a)];
  }
}

/* ---------- the tool ---------- */

/**
 * Runs one command line. `out` and `fail` take its lines; `fetcher` is how the server is asked; `env` is where the
 * flags' fallbacks come from. Resolves to the exit code: 0 done, 1 refused or unreachable, 2 a wrong command line.
 */
export async function moderate(argv, { env = process.env, out = console.log, fail = console.error, fetcher = fetch } = {}) {
  let ask, flags;
  try {
    const line = read(argv);
    flags = line.flags;
    if (line.command === "help" || line.command === "-h") { out(USAGE); return 0; }
    ask = request(line.command, line.named, flags);
  } catch (error) {
    if (!(error instanceof Usage)) throw error;
    fail(`${error.message}\n${USAGE}`);
    return 2;
  }
  const url = (flags.url ?? `http://${flags.host ?? env.CHOW_HOST ?? "127.0.0.1"}:${flags.port ?? env.CHOW_PORT ?? "8787"}`).replace(/\/+$/, "") + "/api/moderation";
  const dataDir = path.resolve(projectRoot, flags.data ?? env.CHOW_DATA ?? ".wrangler/state");
  const post = async (key, body) => {
    const res = await fetcher(url, { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  try {
    let key = flags.key ?? storedKey(dataDir);
    // No key yet: nobody has knocked since this database was made. A knock has the server make one; then it's there to read.
    if (!key) { await post("", { action: "list" }); key = storedKey(dataDir); }
    if (!key) { fail(`The server at ${url} made no key in ${dataDir}. Is that the database it is serving? (--data, --port)`); return 1; }
    const { status, data } = await post(key, ask);
    if (status === 401) { fail(`The server at ${url} didn’t take the key from ${flags.key ? "--key" : dataDir}. Is that the database it is serving? (--data, --port)`); return 1; }
    if (status !== 200) { fail(data.error ? String(data.error) : `The server answered ${status}.`); return 1; }
    if (flags.json) out(JSON.stringify(data, null, 2));
    else for (const line of ask.action === "list" ? sayList(data, !!flags.all) : ask.action === "show" ? sayShow(data) : sayDone(ask.action, data)) out(line);
    return 0;
  } catch (error) {
    // fetch says only "fetch failed" when nothing is listening; anything else says what it is.
    const unreachable = error instanceof TypeError && /fetch failed/i.test(error.message);
    fail(unreachable ? `No server answering at ${url}. Is chow running there? (--port, --host, --url)` : String(error?.message ?? error));
    return 1;
  }
}

// Run as a script, by whatever path: /opt/chow/current is a link to the release, and node knows this file by where it really is.
if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exit(await moderate(process.argv.slice(2)));
}

import type { Notice, NoticeKind, NoticePayload } from "./notices";
import { money } from "./words.ts";

// The words of each notice as an email: plain text, one subject, what happened, where to go, and how to stop them.

export type Mail = { subject: string; text: string };
const str = (p: NoticePayload, k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
const num = (p: NoticePayload, k: string) => (typeof p[k] === "number" ? (p[k] as number) : 0);
/** "Tuesday 15 January" for 2030-01-15, wherever the reader is: the date is the group's day as it stands. */
export function longDay(date: string): string {
  const d = new Date(date + "T12:00:00Z");
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one + "s"}`;

/** Which notices an account that asked for "requests and bookings" still gets: everything but talk and menus. */
export const NEEDED: ReadonlySet<NoticeKind> = new Set(["request", "approved", "declined", "removed", "booked", "givenUp", "remind", "callAsked", "callAnswered", "offerMade", "offerAnswered", "owedFixed", "reset", "emailChanged"]);
/** Notices about the account itself, sent whatever it asked for about its groups. */
export const ACCOUNT: ReadonlySet<NoticeKind> = new Set(["reset", "emailChanged"]);

/** `link`: where to carry on, in the app; `manage`: where to change or stop email, under every message. */
export function renderNotice(n: Pick<Notice, "kind" | "payload">, link: string, manage: string): Mail {
  const p = n.payload, group = str(p, "group") || "your group", date = str(p, "date") ? longDay(str(p, "date")) : "";
  const foot = `\n\n— chow · ${link}\nEmail from chow: ${manage}`;
  const mail = (subject: string, body: string): Mail => ({ subject, text: body + foot });
  switch (n.kind) {
    case "request": {
      const role = str(p, "role") === "cook" ? " as a cook" : str(p, "role") === "paid" ? " with a paid spot" : "";
      return mail(`${str(p, "name")} asked to join ${group}`, `${str(p, "name")} (${plural(num(p, "diners"), "diner")}) asked to join ${group}${role}. Say yes or no in People.`);
    }
    case "approved": return mail(`You’re in: ${group} said yes`, `Good news: ${group} said yes. The week, the chat and the addresses are open to you now.`);
    case "declined": return mail(`${group} couldn’t take your request`, `${group} couldn’t take your request this time. If things change, you can ask again.`);
    case "removed": return mail(`You’ve been removed from ${group}`, `A host removed your household from ${group}. Anything still owed with you on it was marked paid by them. If this is a surprise, ask them.`);
    case "booked": return mail(`${str(p, "who")} booked for ${date}`, `${str(p, "who")} booked ${plural(num(p, "plates"), "plate")} ${str(p, "mode") === "pickup" ? "to pick up" : "at the table"} for your dinner on ${date}.`);
    case "givenUp": return mail(`${str(p, "by")} gave up ${date}: a cook is needed`, `${str(p, "by")} gave up cooking ${date} in ${group}. Your booking is kept, and a replacement cook is needed: anyone can take it over.`);
    case "menu": {
      const menu = str(p, "menu");
      return mail(menu ? `${str(p, "cook")}’s dinner on ${date}: ${menu}` : `${str(p, "cook")} is cooking ${date}`, menu ? `${str(p, "cook")} is cooking ${menu} on ${date} in ${group}. You’re booked in.` : `${str(p, "cook")} is cooking on ${date} in ${group}, and you’re booked in. The menu is still to come.`);
    }
    case "remind": return mail(`Are you coming on ${date}?`, `${str(p, "cook")} is cooking ${str(p, "menu") || "dinner"} on ${date} in ${group} and hasn’t heard from you. Say whether you’re coming, in the week.`);
    case "callAsked": return mail(`${str(p, "by")} asked you to cover ${date}`, `${str(p, "by")} asked you to cook their night on ${date} in ${group}, for the night you owe them. Accept or decline in Money.`);
    case "callAnswered": return mail(`${str(p, "by")} ${str(p, "status") === "accepted" ? "will cover" : "can’t cover"} ${date}`, `${str(p, "by")} ${str(p, "status") === "accepted" ? "accepted: they’ll cook your night on" : "declined covering your night on"} ${date} in ${group}.`);
    case "offerMade": {
      const price = num(p, "cents") ? money(num(p, "cents"), str(p, "currency") || "GBP") : "";
      const terms = p.owe ? "for a night they’ll owe you" : price ? `for ${price}` : "";
      return p.asked
        ? mail(`${str(p, "by")} asked you to cook ${date} in their place`, `${str(p, "by")} asked you to cook their night on ${date} in ${group} ${terms}. Accept or decline in the week.`)
        : mail(`${str(p, "by")} is offering ${date} ${terms}`, `${str(p, "by")} can’t cook their night on ${date} in ${group} and is offering it to anyone ${terms}. First to accept cooks it.`);
    }
    case "offerAnswered": return mail(`${str(p, "by")} ${str(p, "status") === "accepted" ? "will cook" : "won’t cook"} ${date}`, `${str(p, "by")} ${str(p, "status") === "accepted" ? "accepted: they’ll cook your night on" : "declined cooking your night on"} ${date} in ${group}.`);
    case "owedFixed": return mail(`A cooking night owed is made up`, `${str(p, "by")} marked an owed cooking night in ${group} as made up. It’s off the list in Money.`);
    case "chat": return mail(`New messages in ${group}`, `New messages in ${group}.`);
    case "reset": return mail("Reset your chow password", `Someone asked to reset the password for this chow account. If that was you, choose a new one here within the hour:\n${str(p, "link")}\n\nIf it wasn’t, nothing has changed: just ignore this.`);
    case "emailChanged": return mail("Your chow email changed", `The email on your chow account changed to ${str(p, "to")}. If that wasn’t you, sign in with your password and change it back, or use your recovery code.`);
  }
}

/** Several messages in one group as one email: who said what, newest last, up to a few. */
export function renderChatDigest(group: string, lines: { name: string; text: string }[], link: string, manage: string): Mail {
  const shown = lines.slice(-6).map((l) => `${l.name}: ${l.text.length > 140 ? l.text.slice(0, 139) + "…" : l.text}`);
  const more = lines.length > shown.length ? `\n…and ${plural(lines.length - shown.length, "earlier message")}.` : "";
  return { subject: `${plural(lines.length, "new message")} in ${group}`, text: `${shown.join("\n")}${more}\n\n— chow · ${link}\nEmail from chow: ${manage}` };
}

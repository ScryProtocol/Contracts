import test from "node:test";
import assert from "node:assert/strict";
import { PAY_STARTS, payLink, payLinks } from "../app/lib/pay-link.ts";

// A household's "how to pay you" note, read for its pay links (app/lib/pay-link.ts): which words count as one, what the
// address handed back is for each provider, and that nothing a note says can turn it into anything else.

const owed = (cents, currency, memo) => ({ cents, currency, ...(memo === undefined ? {} : { memo }) });
const url = (note, ...of) => payLink(note, of.length ? owed(...of) : undefined)?.url ?? null;

/** The only hosts a link may ever be on. */
const HOSTS = ["paypal.me", "monzo.me", "revolut.me", "venmo.com", "cash.app", "wise.com"];
/** A link as it must always be: plain https on one of those hosts, and exactly the address a browser would open. */
function sound(link, note) {
  const u = new URL(link.url);
  assert.equal(u.protocol, "https:", `https only, for: ${note}`);
  assert.ok(HOSTS.includes(u.host), `an allowed host, not ${u.host}, for: ${note}`);
  assert.equal(u.username + u.password + u.port + u.hash, "", `no sign-in, port or fragment, for: ${note}`);
  assert.equal(u.href, link.url, `nothing a browser would rewrite (dot segments, escapes), for: ${note}`);
}

test("each provider's link opens its page, with what's owed filled in where the page takes an amount", () => {
  assert.deepEqual(payLink("paypal.me/samcook", owed(1250, "GBP")), {
    provider: "PayPal", url: "https://paypal.me/samcook/12.50GBP", prefilled: true, onlyLink: true,
  });
  assert.deepEqual(payLink("monzo.me/samcook", owed(1250, "GBP", "Camden Club")), {
    provider: "Monzo", url: "https://monzo.me/samcook/12.50?d=Camden%20Club", prefilled: true, onlyLink: true,
  });
  assert.deepEqual(payLink("venmo.com/u/sam-cook", owed(1500, "USD", "Supper")), {
    provider: "Venmo", url: "https://venmo.com/sam-cook?txn=pay&amount=15.00&note=Supper", prefilled: true, onlyLink: true,
  });
  assert.deepEqual(payLink("cash.app/$samcook", owed(950, "USD")), {
    provider: "Cash App", url: "https://cash.app/$samcook/9.50", prefilled: true, onlyLink: true,
  });
  // Revolut and Wise are opened as they are: the amount is typed on the page.
  assert.deepEqual(payLink("revolut.me/samcook", owed(625, "EUR")), {
    provider: "Revolut", url: "https://revolut.me/samcook", prefilled: false, onlyLink: true,
  });
  assert.deepEqual(payLink("wise.com/pay/me/samcook", owed(1000, "GBP")), {
    provider: "Wise", url: "https://wise.com/pay/me/samcook", prefilled: false, onlyLink: true,
  });
});

test("every way a link is written comes to the same address", () => {
  for (const note of [
    "paypal.me/samcook", "PayPal.Me/samcook", "www.paypal.me/samcook", "http://paypal.me/samcook", "https://paypal.me/samcook",
    "HTTPS://WWW.PAYPAL.ME/samcook/", "https://www.paypal.com/paypalme/samcook", "paypal.com/paypalme/samcook/",
    // As the PayPal app shares it, and with an amount of its own: what's owed goes in its place.
    "https://paypal.me/samcook?country.x=GB&locale.x=en_GB", "paypal.me/samcook#pay", "paypal.me/samcook/20", "paypal.me/samcook/5.5USD",
  ]) assert.equal(url(note, 800, "USD"), "https://paypal.me/samcook/8.00USD", note);
  for (const note of ["monzo.me/samcook", "https://monzo.me/samcook/10.00?d=pizza&h=AbC123", "Monzo.me/samcook/3"]) {
    assert.equal(url(note, 800, "GBP"), "https://monzo.me/samcook/8.00", note);
  }
  for (const note of ["venmo.com/sam-cook", "venmo.com/u/sam-cook", "https://venmo.com/u/sam-cook/", "https://account.venmo.com/u/sam-cook", "www.venmo.com/sam-cook?txn=pay&amount=1"]) {
    assert.equal(url(note, 800, "USD"), "https://venmo.com/sam-cook?txn=pay&amount=8.00", note);
    assert.equal(url(note), "https://venmo.com/u/sam-cook", note);
  }
  for (const note of ["cash.app/$samcook", "cash.app/samcook", "https://cash.app/$samcook/5", "Cash.App/$samcook/"]) {
    assert.equal(url(note, 800, "USD"), "https://cash.app/$samcook/8.00", note);
  }
  assert.equal(url("https://www.revolut.me/samcook/"), "https://revolut.me/samcook");
  assert.equal(url("https://wise.com/pay/me/samcook?utm_source=share"), "https://wise.com/pay/me/samcook");
  // A handle keeps the capitals it was typed with.
  assert.equal(url("PAYPAL.ME/SamCook"), "https://paypal.me/SamCook");
});

test("an amount is only ever filled in for a currency the page takes it in", () => {
  for (const currency of ["GBP", "USD", "EUR"]) {
    assert.equal(url("paypal.me/sam", 1250, currency), `https://paypal.me/sam/12.50${currency}`);
  }
  // Monzo is pounds, Venmo and Cash App dollars: in any other currency it's their plain page, and nothing is claimed.
  for (const [note, currency, plain] of [
    ["monzo.me/sam", "USD", "https://monzo.me/sam"], ["monzo.me/sam", "EUR", "https://monzo.me/sam"],
    ["venmo.com/u/sam-cook", "GBP", "https://venmo.com/u/sam-cook"], ["venmo.com/sam-cook", "EUR", "https://venmo.com/u/sam-cook"],
    ["cash.app/$sam", "GBP", "https://cash.app/$sam"], ["cash.app/$sam", "EUR", "https://cash.app/$sam"],
    // A currency chow doesn't have, or not a currency at all, is never guessed at.
    ["paypal.me/sam", "JPY", "https://paypal.me/sam"], ["paypal.me/sam", "gbp", "https://paypal.me/sam"], ["paypal.me/sam", "", "https://paypal.me/sam"],
    ["paypal.me/sam", "GBP/../x", "https://paypal.me/sam"],
  ]) {
    assert.deepEqual(payLink(note, owed(1250, currency, "Supper")), { provider: payLink(note).provider, url: plain, prefilled: false, onlyLink: true }, `${note} in ${currency}`);
  }
});

test("the amount is pounds and pence to two places, and only a whole number of pence above nothing", () => {
  assert.equal(url("paypal.me/sam", 1, "GBP"), "https://paypal.me/sam/0.01GBP");
  assert.equal(url("paypal.me/sam", 5, "GBP"), "https://paypal.me/sam/0.05GBP");
  assert.equal(url("paypal.me/sam", 700, "GBP"), "https://paypal.me/sam/7.00GBP");
  assert.equal(url("paypal.me/sam", 123456, "GBP"), "https://paypal.me/sam/1234.56GBP");
  for (const cents of [0, -500, 12.5, NaN, Infinity, 2 ** 60, "1250", null, undefined]) {
    assert.deepEqual(payLink("paypal.me/sam", { cents, currency: "GBP" }), { provider: "PayPal", url: "https://paypal.me/sam", prefilled: false, onlyLink: true }, `cents: ${cents}`);
  }
  // With nothing owed to fill in (a profile being typed), it's their page.
  assert.deepEqual(payLink("monzo.me/sam"), { provider: "Monzo", url: "https://monzo.me/sam", prefilled: false, onlyLink: true });
});

test("a note of several words goes with the amount as written, and can't add anything to the address", () => {
  // Spaces as %20, never +: an app opening the link may show a + as a +.
  assert.equal(url("monzo.me/sam", 500, "GBP", "Camden Supper Club"), "https://monzo.me/sam/5.00?d=Camden%20Supper%20Club");
  assert.equal(url("venmo.com/sam-cook", 500, "USD", "Camden Supper Club"), "https://venmo.com/sam-cook?txn=pay&amount=5.00&note=Camden%20Supper%20Club");
  // One line, trimmed; none at all leaves the parameter out.
  assert.equal(url("monzo.me/sam", 500, "GBP", "  Camden\n\tSupper   Club "), "https://monzo.me/sam/5.00?d=Camden%20Supper%20Club");
  assert.equal(url("monzo.me/sam", 500, "GBP", "   "), "https://monzo.me/sam/5.00");
  assert.equal(url("venmo.com/sam-cook", 500, "USD", ""), "https://venmo.com/sam-cook?txn=pay&amount=5.00");
  // Whatever a group is called, it comes back out as the note and nothing else: no second amount, no fragment.
  for (const memo of ["Fish & Chips", "Sam's Supper", "x&amount=999.00&recipients=mallory", "a=b?c#d/e\\f", "50% off + more", "Sam’s “Supper” ‘Club’", "Zoë’s 晩ごはん 🍜", "<script>alert(1)</script>", "\"'><img src=x>"]) {
    const venmo = payLink("venmo.com/sam-cook", owed(500, "USD", memo));
    sound(venmo, memo);
    const q = new URL(venmo.url).searchParams;
    assert.deepEqual([...q.keys()], ["txn", "amount", "note"], memo);
    assert.deepEqual([q.get("txn"), q.get("amount"), q.get("note")], ["pay", "5.00", memo], memo);
    const monzo = payLink("monzo.me/sam", owed(500, "GBP", memo));
    sound(monzo, memo);
    assert.equal(new URL(monzo.url).pathname, "/sam/5.00", memo);
    assert.deepEqual([...new URL(monzo.url).searchParams], [["d", memo]], memo);
    assert.ok(!/[+ "'<>\\]/.test(monzo.url + venmo.url), `nothing unescaped, for: ${memo}`);
  }
  // Sixty characters at most, counted as people count them: an emoji on the line is kept whole or dropped, never halved.
  const long = "x".repeat(59) + "🍜🍜";
  assert.equal(new URL(url("monzo.me/sam", 500, "GBP", long)).searchParams.get("d"), "x".repeat(59) + "🍜");
  assert.equal(new URL(url("monzo.me/sam", 500, "GBP", "y".repeat(200))).searchParams.get("d"), "y".repeat(60));
  // Half an emoji (a lone surrogate) can't go in an address: the link is made without the note.
  assert.equal(url("monzo.me/sam", 500, "GBP", "Supper \uD83C"), "https://monzo.me/sam/5.00");
  assert.equal(url("venmo.com/sam-cook", 500, "USD", "\uDF5C"), "https://venmo.com/sam-cook?txn=pay&amount=5.00");
});

test("a link is found among other words, without the punctuation around it", () => {
  for (const note of [
    "Prefer paypal.me/samcook, or cash at the door.", "PayPal: paypal.me/samcook", "paypal.me/samcook.", "paypal.me/samcook!", "paypal.me/samcook?",
    "paypal.me/samcook…", "paypal.me/samcook...", "Pay me at paypal.me/samcook: thanks", "(paypal.me/samcook)", "[paypal.me/samcook]", "<https://paypal.me/samcook>",
    "\"paypal.me/samcook\"", "'paypal.me/samcook'", "“paypal.me/samcook”", "‘paypal.me/samcook’.", "cash;paypal.me/samcook;bank", "cash,paypal.me/samcook",
    "bank\ttransfer\nor\u00A0paypal.me/samcook", "paypal.me/samcook/.", "(https://www.paypal.com/paypalme/samcook/20?x=1).",
  ]) {
    const link = payLink(note, owed(700, "GBP"));
    assert.equal(link?.url, "https://paypal.me/samcook/7.00GBP", note);
    sound(link, note);
  }
  // The first link in the note is the one; a word that only looks like one doesn't hide a link after it.
  assert.equal(payLink("paypal.me/sam or monzo.me/sam")?.provider, "PayPal");
  assert.equal(payLink("monzo.me/sam, else paypal.me/sam")?.provider, "Monzo");
  assert.equal(url("venmo.com/code?user_id=123 or cash.app/$sam"), "https://cash.app/$sam");
  assert.equal(url("sam@paypal.me/x, or revolut.me/sam"), "https://revolut.me/sam");
});

test("onlyLink says whether the note has anything to add beside the buttons", () => {
  for (const note of [
    "paypal.me/sam", "  paypal.me/sam  ", "paypal.me/sam.", "(paypal.me/sam)", "paypal.me/sam :)", "→ paypal.me/sam 🙂", "https://paypal.me/sam?locale.x=en_GB",
    // A second link is a button of its own, and the words between links are only what joins them.
    "paypal.me/sam monzo.me/sam", "paypal.me/sam, $sam", "paypal.me/sam or $sam", "paypal.me/sam OR $sam", "paypal.me/sam and $sam", "paypal.me/sam / $sam",
    "paypal.me/sam; $sam; revolut.me/sam", "(paypal.me/sam) or ($sam).", "paypal.me/sam\n$sam",
    // The same name twice with one provider says nothing new.
    "cash.app/$sam or $sam", "paypal.me/Sam / paypal.com/paypalme/sam",
  ]) {
    for (const link of [payLink(note), ...payLinks(note)]) assert.equal(link?.onlyLink, true, note);
  }
  for (const note of [
    "Prefer paypal.me/sam", "paypal.me/sam or cash", "paypal.me/sam, ref 42", "paypal.me/sam 現金でも", "paypal.me/sam, $sam or cash", "PayPal paypal.me/sam / Cash App $sam",
    "paypal.me/sam $sam $25", "paypal.me/sam orr $sam",
    // Another name with a provider that already has its button is something only the note says.
    "$sam or $other", "paypal.me/sam / paypal.me/samcook",
  ]) {
    for (const link of [payLink(note), ...payLinks(note)]) assert.equal(link?.onlyLink, false, note);
  }
});

test("a note with no pay link in it has none", () => {
  for (const note of [undefined, "", "   ", "cash is fine", "04-00-04 12345678", "sam@example.com", "PayPal", "paypal", "paypal.me", "paypal.me/", "monzo", "@samcook on Venmo", "samcook", "ask me", "/", "or", "paypal.me/sam/$sam"]) {
    assert.equal(payLink(note, owed(1000, "GBP")), null, `expected none for: ${note}`);
    assert.deepEqual(payLinks(note, owed(1000, "GBP")), [], `expected none for: ${note}`);
  }
});

test("a Cash App name by itself is a link: a $ and then a letter", () => {
  for (const note of ["$samcook", " $samcook ", "$samcook.", "($samcook)", "“$samcook”", "'$samcook'", "Cash App: $samcook", "cash or $samcook, thanks", "$samcook!", "<$samcook>"]) {
    const link = payLink(note, owed(950, "USD"));
    assert.deepEqual([link?.provider, link?.url, link?.prefilled], ["Cash App", "https://cash.app/$samcook/9.50", true], note);
    sound(link, note);
    // Dollars only, as with its address written out: in any other currency it's the plain page.
    assert.deepEqual(payLink(note, owed(950, "GBP")), { ...payLink(note), provider: "Cash App", url: "https://cash.app/$samcook", prefilled: false }, note);
  }
  // The name as typed, the same as its address gives; and as long as a handle can be.
  assert.equal(url("$SamCook"), "https://cash.app/$SamCook");
  assert.equal(url("$sam.cook_2-go"), "https://cash.app/$sam.cook_2-go");
  assert.equal(url("$s"), null, "one of a dollar's own letters");
  assert.equal(url("$x"), "https://cash.app/$x");
  assert.equal(url(`$${"a".repeat(40)}`), `https://cash.app/$${"a".repeat(40)}`);
  assert.equal(url(`$${"a".repeat(41)}`), null);
  assert.deepEqual(payLink("$samcook"), payLink("cash.app/$samcook"));
});

test("an amount of money is never a Cash App name, however it's written", () => {
  for (const note of [
    "$25", "$12.50", "$5", "$0", "$1,000", "$5k", "$20USD", "$3.50/night", "US$25", "A$25", "$ 25", "$", "$$", "$$$", "25$", "£25", "€25", "£sam", "€sam",
    // Led by a dollar's own letters, as some write them; and the letters alone.
    "$US25", "$us25", "$USD25", "$A25", "$a12.50", "$AU25", "$AUD25", "$C25", "$CA25", "$CAD25", "$NZ25", "$NZD5", "$HK25", "$HKD100", "$S25", "$SG25", "$SGD25",
    "$US", "$USD", "$usd", "$AUD", "$CAD", "$NZD", "$A", "$c", "$S",
    "about $25 a week", "send $12.50 to 04-00-04 12345678", "$25 cash", "pay me $US25",
  ]) {
    assert.equal(payLink(note, owed(1000, "USD")), null, `expected none for: ${note}`);
    assert.deepEqual(payLinks(note, owed(1000, "USD")), [], `expected none for: ${note}`);
  }
  // Beside a real link, an amount stays words: it's no second button, and the note is still shown.
  assert.deepEqual(payLinks("paypal.me/sam $25").map(l => [l.provider, l.onlyLink]), [["PayPal", false]]);
  assert.deepEqual(payLinks("$sam $25").map(l => [l.url, l.onlyLink]), [["https://cash.app/$sam", false]]);
});

test("a Cash App name is only a plain handle after one $: nothing before, after or instead", () => {
  for (const note of [
    // Something before the $, or more than a handle after it.
    "x$sam", "sam$", "pay$sam", "@$sam", "=$sam", "/$sam", "\\$sam", "#$sam", "$$sam", "$ sam", "$-sam", "$_sam", "$.sam", "$1sam", "$sam$cook", "$sam/20", "$sam/", "$sam/../x",
    "$sam?next=https://evil.example", "$sam#x", "$sam@evil.example", "$sam:pw@evil.example", "$sam%2Fx", "$sam%20cook", "$sam\\cook", "$sam&x=1", "$sam=1", "$sam<b>", "$<script>",
    "$sam’s", "$samé",
    // Signs and letters that only look like these: a full-width or small dollar sign, Cyrillic а, long s, the Kelvin sign, a zero-width space.
    "＄sam", "﹩sam", "$sаm", "$ſam", "$Kim", "$sam​", "$​sam", "‮$sam",
    // A script in the note gets no button at all, whatever else it says.
    "javascript:alert(1) $sam", "$sam javascript:alert(1)", "data:text/html,x $sam",
  ]) {
    assert.equal(payLink(note, owed(1000, "USD", "Supper")), null, `expected none for: ${note}`);
    assert.deepEqual(payLinks(note, owed(1000, "USD", "Supper")), [], `expected none for: ${note}`);
  }
});

test("every link in a note is found, in the order given, however they're joined", () => {
  const two = [
    "paypal.me/sam, cash.app/$sam", "paypal.me/sam / $sam", "paypal.me/sam or $sam", "paypal.me/sam; $sam", "paypal.me/sam $sam", "paypal.me/sam,$sam", "paypal.me/sam\n$sam",
    "paypal.me/sam\t/\t$sam", "paypal.me/sam , or ; / $sam", "PayPal: paypal.me/sam. Cash App: $sam.", "(https://www.paypal.com/paypalme/sam/20?x=1) or “cash.app/$sam/5”",
  ];
  for (const note of two) {
    assert.deepEqual(payLinks(note).map(l => [l.provider, l.url, l.prefilled]), [["PayPal", "https://paypal.me/sam", false], ["Cash App", "https://cash.app/$sam", false]], note);
    // What's owed goes on each, where its page takes an amount in that currency.
    assert.deepEqual(payLinks(note, owed(1250, "USD")).map(l => [l.url, l.prefilled]), [["https://paypal.me/sam/12.50USD", true], ["https://cash.app/$sam/12.50", true]], note);
    assert.deepEqual(payLinks(note, owed(1250, "GBP")).map(l => [l.url, l.prefilled]), [["https://paypal.me/sam/12.50GBP", true], ["https://cash.app/$sam", false]], note);
    // payLink is the first of them, as it always was.
    assert.deepEqual(payLink(note, owed(1250, "USD")), payLinks(note, owed(1250, "USD"))[0], note);
    for (const link of payLinks(note, owed(1250, "USD", "Supper"))) sound(link, note);
  }
  assert.deepEqual(payLinks("$sam / paypal.me/sam").map(l => l.provider), ["Cash App", "PayPal"], "the note's own order");
  const all = "paypal.me/sam $sam venmo.com/u/sam-cook monzo.me/sam revolut.me/sam wise.com/pay/me/sam";
  assert.deepEqual(payLinks(all).map(l => l.provider), ["PayPal", "Cash App", "Venmo", "Monzo", "Revolut", "Wise"]);
  assert.deepEqual(payLinks(all, owed(500, "GBP", "Supper")).map(l => l.url), [
    "https://paypal.me/sam/5.00GBP", "https://cash.app/$sam", "https://venmo.com/u/sam-cook", "https://monzo.me/sam/5.00?d=Supper", "https://revolut.me/sam", "https://wise.com/pay/me/sam",
  ]);
  // A word that isn't a link doesn't hide the ones after it, nor make one of what follows.
  assert.deepEqual(payLinks("venmo.com/code?user_id=123 or $sam, else evil.example/paypal.me/sam or monzo.me/sam").map(l => l.url), ["https://cash.app/$sam", "https://monzo.me/sam"]);
  // One link is still a list of one, and the same link as before.
  assert.deepEqual(payLinks("monzo.me/sam", owed(700, "GBP")), [payLink("monzo.me/sam", owed(700, "GBP"))]);
});

test("each provider has one button: the first name given with it", () => {
  for (const [note, urls] of [
    ["cash.app/$sam or $sam", ["https://cash.app/$sam"]],
    ["$sam or $other", ["https://cash.app/$sam"]],
    ["$other, cash.app/$sam", ["https://cash.app/$other"]],
    ["paypal.me/sam / paypal.com/paypalme/samcook / monzo.me/sam", ["https://paypal.me/sam", "https://monzo.me/sam"]],
    ["venmo.com/sam-cook account.venmo.com/u/other", ["https://venmo.com/u/sam-cook"]],
    ["monzo.me/sam paypal.me/sam monzo.me/sam paypal.me/sam", ["https://monzo.me/sam", "https://paypal.me/sam"]],
  ]) {
    assert.deepEqual(payLinks(note).map(l => l.url), urls, note);
    assert.equal(new Set(payLinks(note).map(l => l.provider)).size, payLinks(note).length, note);
  }
});

test("each provider's start, with a name after it, is that provider's link", () => {
  assert.deepEqual(PAY_STARTS.map(p => p.provider), ["PayPal", "Cash App", "Venmo", "Monzo", "Revolut", "Wise"]);
  for (const { provider, start } of PAY_STARTS) {
    assert.equal(payLink(start), null, `${provider}'s start alone is no link yet`);
    const link = payLink(`${start}sam-cook`, owed(500, "USD", "Supper"));
    assert.equal(link?.provider, provider);
    sound(link, start);
    // Started one after another, as the household form does, each is found.
    assert.equal(payLinks(`04-00-04 12345678, ${start}sam-cook`).length, 1, provider);
  }
  assert.deepEqual(payLinks(PAY_STARTS.map(p => `${p.start}sam-cook`).join(", ")).map(l => l.provider), PAY_STARTS.map(p => p.provider));
});

test("only these hosts, written whole: no other site, look-alike, sign-in, port or scheme", () => {
  for (const note of [
    // Another site, with a pay host somewhere in its address.
    "https://evil.example/paypal.me/sam", "evil.example/?to=paypal.me/sam", "https://evil.example/#paypal.me/sam", "https://evil.example?paypal.me/sam",
    "https://paypal.me.evil.example/sam", "paypal.me.uk/sam", "https://evil.example\\paypal.me/sam",
    // A host that only ends, or starts, like one; and hosts of theirs that aren't a pay page.
    "evil-paypal.me/sam", "notpaypal.me/sam", "xpaypal.me/sam", "paypal.men/sam", "paypal.me./sam", "pay.paypal.me/sam", "m.venmo.com/sam-cook",
    "business.wise.com/pay/me/sam", "wwww.paypal.me/sam", "www.www.paypal.me/sam", "constructor/sam", "__proto__/sam", "tostring/sam", "valueOf/sam",
    // Sign-in parts, ports, and anything before the host.
    "user@paypal.me/sam", "https://paypal.me@evil.example/sam", "https://paypal.me:pw@evil.example/sam", "https://evil.example@paypal.me/sam",
    "paypal.me:8080/sam", "https://paypal.me:443/sam", "=paypal.me/sam", "//paypal.me/sam", "/paypal.me/sam", "\\paypal.me/sam",
    // Any scheme but http(s), and a note with a script in it gets no button whatever else it says.
    "ftp://paypal.me/sam", "intent://paypal.me/sam", "paypal://paypal.me/sam", "javascript://paypal.me/sam", "javascript:paypal.me/sam",
    "javascript:alert(1) paypal.me/sam", "paypal.me/sam javascript:alert(1)", "JaVaScRiPt:alert(1) monzo.me/sam", "data:text/html,x paypal.me/sam",
    "vbscript:x paypal.me/sam", "blob:https://paypal.me/sam", "file:///paypal.me/sam",
    // Letters that only look like these: Cyrillic а, a full-width host, an ideographic full stop, the Kelvin sign, long s.
    "pаypal.me/sam", "ｐａｙｐａｌ.me/sam", "paypal。me/sam", "paypal．me/sam", "\u212Aaypal.me/sam", "ca\u017Fh.app/$sam", "xn--pypal-4ve.me/sam",
  ]) {
    assert.equal(payLink(note, owed(1000, "GBP", "Supper")), null, `expected none for: ${note}`);
  }
});

test("only a plain handle on the page's own path: nothing that climbs, escapes or carries on", () => {
  for (const note of [
    // Dot segments, plain or escaped, which a browser would resolve to somewhere else.
    "paypal.me/.", "paypal.me/..", "paypal.me/../admin", "paypal.me/./sam", "paypal.me/sam/../../admin", "paypal.me/sam/../x", "paypal.me/%2e%2e/admin",
    "paypal.me/..%2fadmin", "wise.com/pay/me/..", "wise.com/pay/me/../../login", "cash.app/$/../x", "paypal.me//sam", "paypal.me///evil.example",
    // A handle is letters, digits and . _ - after a letter or digit, forty at most.
    "paypal.me/sam@evil.example", "paypal.me/sam%20cook", "paypal.me/sam%2Fcook", "paypal.me/sam\\cook", "paypal.me/sam:cook", "paypal.me/sam=cook",
    "paypal.me/<script>", "paypal.me/sam<b>", "paypal.me/sam&x=1", "paypal.me/sam$cook", "paypal.me/~sam", "paypal.me/-sam", "paypal.me/_sam", "paypal.me/.sam",
    "paypal.me/sam\u200B", "paypal.me/s\u0430m", "paypal.me/\u017Fam", "paypal.me/\u212Aim", "paypal.me/samé", "paypal.me/sam’s", `paypal.me/${"a".repeat(41)}`,
    "cash.app/$", "cash.app/$$sam", "cash.app/$-sam", "cash.app/£sam",
    // Not the path a pay page has: more after the handle than an amount, or a page of theirs that isn't a person.
    "paypal.me/sam/qr", "paypal.me/sam/20/x", "paypal.me/sam/-20", "paypal.me/sam/20.555", "paypal.me/sam/1e3", "monzo.me/sam/10/extra",
    "paypal.com/sam", "paypal.com/donate/sam", "paypal.com/paypalme", "paypal.com/paypalme/", "paypal.com/signin/paypalme/sam",
    "revolut.me/r/AbCdEf", "revolut.me/sam/gbp/5.00", "venmo.com/code?user_id=1234567890", "venmo.com/u", "venmo.com/u/", "venmo.com/u/code",
    "venmo.com/sam-cook/5", "account.venmo.com/sam-cook", "account.venmo.com/pay?recipients=sam-cook", "wise.com/sam", "wise.com/pay/sam", "wise.com/other/sam",
    "wise.com/pay/me", "wise.com/pay/me/", "wise.com/pay/business/sam", "wise.com/pay/me/sam/5",
  ]) {
    assert.equal(payLink(note, owed(1000, "GBP", "Supper")), null, `expected none for: ${note}`);
  }
  assert.equal(url(`paypal.me/${"a".repeat(40)}`), `https://paypal.me/${"a".repeat(40)}`);
  assert.equal(url("monzo.me/sam.cook_2-go"), "https://monzo.me/sam.cook_2-go");
});

test("whatever is put around a pay host, a link is that host's page over https or nothing", () => {
  const starts = ["", "https://", "http://", "HTTPS://www.", "javascript:", "data:", "//", "x@", "evil.example/", "https://evil.example/?u=", "\u202E", "(", "“"];
  const hosts = ["paypal.me", "paypal.com/paypalme", "monzo.me", "revolut.me", "venmo.com", "venmo.com/u", "account.venmo.com/u", "cash.app", "wise.com/pay/me"];
  const paths = ["/sam", "/$sam", "/sam/20", "/sam/..", "/../sam", "/sam?next=https://evil.example", "/sam#@evil.example", "/sam@evil.example", "/sam%0d%0aSet-Cookie:x",
    "/sam/\u202E", "/sam”.", "/sam).", "/sam//evil.example", "/sam\\@evil.example", "/SAM-cook_1.x/"];
  let links = 0;
  for (const start of starts) for (const host of hosts) for (const path of paths) {
    const note = start + host + path;
    for (const [cents, currency] of [[1250, "GBP"], [1250, "USD"], [0, ""]]) {
      const link = payLink(note, owed(cents, currency, "Supper & “friends” <3"));
      if (!link) continue;
      links++;
      sound(link, note);
      assert.equal(new URL(link.url).host, host.split("/")[0].replace("account.", "").replace("paypal.com", "paypal.me"), note);
      assert.match(new URL(link.url).pathname, /^\/(?:u\/|pay\/me\/|\$)?(?:sam|SAM-cook_1\.x)(?:\/12\.50(?:GBP|USD)?)?$/, note);
    }
  }
  assert.ok(links > 100, `the sweep makes links to check (${links})`);
});

test("however a note's words are joined, each button is a pay host's page over https or nothing", () => {
  const words = [
    "paypal.me/sam", "$sam", "cash.app/$sam/5", "venmo.com/u/sam-cook?next=//evil.example", "wise.com/pay/me/sam#@evil.example",
    "javascript:alert(1)", "https://evil.example/?u=paypal.me/sam", "evil.example/$sam", "$sam@evil.example", "$sam/..", "$25", "＄sam", "£sam",
    "monzo.me/sam/../x", "x@monzo.me/sam", "//revolut.me/sam",
  ];
  const joins = [" ", ", ", "; ", " or ", " and ", " / ", "/", "\n"];
  let links = 0;
  for (const a of words) for (const b of words) for (const join of joins) {
    const note = a + join + b;
    const found = payLinks(note, owed(1250, "USD", "Supper & “friends” <3"));
    assert.ok(found.length <= 2 && new Set(found.map(l => l.provider)).size === found.length, note);
    assert.deepEqual(payLink(note, owed(1250, "USD", "Supper & “friends” <3")), found[0] ?? null, note);
    for (const link of found) {
      links++;
      sound(link, note);
      const u = new URL(link.url);
      assert.match(u.pathname + u.search, /^\/(?:\$sam\/12\.50|sam\/12\.50USD|sam-cook\?txn=pay&amount=12\.50&note=[^&#]+|pay\/me\/sam)$/, note);
    }
  }
  assert.ok(links > 100, `the sweep makes links to check (${links})`);
});

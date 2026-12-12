"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import AppSheets, { type SheetState } from "./components/app-sheets";
import Discovery from "./components/discovery";
import { loadMode } from "./components/group-sheets";
import { Icon, type IconName } from "./components/icons";
import { defaultWeek, failure, greet, householdNames, isHostIn, todayIn } from "./components/kit";
import { Landing, Welcome } from "./components/landing";
import PeopleView from "./components/people-view";
import { PlusProvider } from "./components/plus";
import { TIER_NAME } from "./lib/plus-tiers";
import { PushOffer } from "./components/push";
import { ChatComposer, ChatView, MoneyView } from "./components/social-views";
import { Avatar, Mascot, ToastProvider, accentVars, worldVars } from "./components/ui";
import WeekView from "./components/week-view";
import { moneyDue } from "./lib/money";
import { useChow, type Act } from "./lib/use-chow";
import { signOut as signOutEverywhere } from "./lib/auth-client";
import { forgetPush, iosHomeScreen, keepPushing, pushAsked } from "./lib/push-client";
import { markChatSeen, syncPlus, takePlusReturn, takePlusThen } from "./lib/client";
import { withBase } from "./lib/base-path";
import { isDemoGroup } from "./lib/demo-groups";
import type { Bootstrap, Color, GroupState } from "./lib/types";

type Tab = "week" | "chat" | "money" | "people";

// v8's dock: each section has its own pastel world.
const TABS: { id: Tab; label: string; icon: IconName; world: Color }[] = [
  { id: "week", label: "Week", icon: "bowl", world: "yolk" },
  { id: "chat", label: "Chat", icon: "chat", world: "soda" },
  { id: "money", label: "Money", icon: "coin", world: "matcha" },
  { id: "people", label: "People", icon: "people", world: "ube" },
];

// Device preferences; real group data comes from the server, practice groups from a device sandbox.
const GROUP_KEY = "chow.group";
const TAB_KEY = "chow.tab";
const REOPEN_KEY = "chow.reopen";
/** What to do once signed in and set up: "create" opens Start a group (see startGroup). */
const THEN_KEY = "chow.then";
const isTab = (v: unknown): v is Tab => v === "week" || v === "chat" || v === "money" || v === "people";
/** A device setting read as state begins; on the server, or with storage off, `fallback`. */
function fromDevice<T>(read: () => T, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try { return read(); } catch { return fallback; }
}

// Chat: the newest message seen in each group. The server keeps it per account (GroupState.chatSeen, see
// app/api/messages), so the dot is the same on every device; this device's own copy answers at once, before the next
// load, and is all a practice group has. Read through useSyncExternalStore and written while the Chat tab is open.
const seenKey = (id: string) => "chow.seen." + id;
const seenListeners = new Set<() => void>();
const seenStore = {
  read(groupId: string): number {
    try { return Number(localStorage.getItem(seenKey(groupId))) || 0; } catch { return 0; }
  },
  write(groupId: string, at: number) {
    try { localStorage.setItem(seenKey(groupId), String(at)); } catch { /* storage unavailable */ }
    seenListeners.forEach((hear) => hear());
  },
  subscribe(hear: () => void) {
    seenListeners.add(hear);
    return () => { seenListeners.delete(hear); };
  },
};

export default function ChowClient() {
  const [wantedGroup, setWantedGroup] = useState<string | null>(() => fromDevice(() => localStorage.getItem(GROUP_KEY), null));
  const [tab, setTabState] = useState<Tab>(() => fromDevice(() => { const t = localStorage.getItem(TAB_KEY); return isTab(t) ? t : "week"; }, "week"));
  const [weekPick, setWeekPick] = useState<{ groupId: string; week: string } | null>(null);
  // A password-reset link (see "forgot" in app/api/auth) opens straight on choosing a new password.
  const [sheet, setSheet] = useState<SheetState | null>(() => fromDevice(() => {
    const reset = new URLSearchParams(window.location.search).get("reset");
    return reset ? { kind: "auth", reset } : null;
  }, null));
  const [discovering, setDiscovering] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [legacyName, setLegacyName] = useState<string | null>(null);
  const [authError, setAuthError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const invitePrompted = useRef(false);
  const knownGroups = useRef<Set<string> | null>(null);
  /** A link into the app to open once the next load lands: a group's shared page, or a tapped notification (see openLink). */
  const pendingLink = useRef<string | null>(null);
  // Notifications on this device are offered once, after a first answer (see PushOffer). Back from being sent to an
  // iPhone's home screen for them (or opened there before ever being asked: its storage is its own), the offer waits.
  const [offering, setOffering] = useState(() => fromDevice(() => pushAsked() === "install" || (pushAsked() === "" && iosHomeScreen()), false));
  const offerPush = useCallback(() => { if (pushAsked() !== "done") setOffering(true); }, []);

  const notify = useCallback((text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    try { localStorage.setItem(TAB_KEY, t); } catch { /* storage unavailable */ }
  }, []);

  /**
   * Opens what a link into the app names, `?g=<group>&meal=<dinner>#<tab>`, against `loaded`: one of their groups on
   * that tab, with that dinner's sheet when it's one of the group's; a group on the map, its sheet. False when the
   * group is neither. Where they are otherwise stays as it was: an open sheet is replaced only by the dinner's.
   */
  const openLink = useCallback((href: string, loaded: Bootstrap): boolean => {
    let url: URL;
    try { url = new URL(href, window.location.href); } catch { return false; }
    const g = url.searchParams.get("g"), meal = url.searchParams.get("meal"), hash = url.hash.slice(1);
    const mine = g ? loaded.groups.find((x) => x.id === g) : undefined;
    if (mine) {
      setWantedGroup(mine.id);
      setDiscovering(false);
      if (isTab(hash)) setTab(hash);
      if (meal && mine.dinners.some((d) => d.id === meal)) setSheet({ kind: "meal", groupId: mine.id, mealId: meal });
      return true;
    }
    if (g && loaded.listings.some((l) => l.id === g)) { setPicked(g); setSheet({ kind: "listing", listingId: g, from: "elsewhere" }); return true; }
    return false;
  }, [setTab]);

  // Acting once on what a load says, as it lands (see useChow).
  const onLoad = useCallback((loaded: Bootstrap, inviteCode: string) => {
    // An invite link opens that group's sheet once. Later loads must not reopen it after it's closed. Household first:
    // the load after it's saved comes back here.
    if (inviteCode && !invitePrompted.current && !(loaded.user && !loaded.profile)) {
      invitePrompted.current = true;
      const g = loaded.inviteGroup;
      if (!g) notify("That invite link didn’t open a group. Ask the host for a fresh one.");
      else if (g.relationship === "member") { setWantedGroup(g.id); setDiscovering(false); }
      else { setPicked(g.id); setSheet({ kind: "listing", listingId: g.id, from: "invite" }); }
    }
    // A group's shared page (app/g/[id]) comes into the app with ?g=<id>: that group's sheet once, or the group itself
    // for one of its members. A notification tapped with the app closed opens it the same way, with the dinner and tab.
    const shared = new URLSearchParams(window.location.search).get("g");
    if (shared && !inviteCode && !invitePrompted.current && !(loaded.user && !loaded.profile)) {
      invitePrompted.current = true;
      pendingLink.current = window.location.href;
    }
    // A notification tapped with the app open lands here too, after the load it asked for (see the worker's message below).
    if (pendingLink.current && !(loaded.user && !loaded.profile)) {
      const href = pendingLink.current;
      pendingLink.current = null;
      if (!openLink(href, loaded)) notify("That group isn’t on the map any more. Ask its host for an invite link.");
    }
    // After signing in from a group's sheet, come straight back to that group; after signing in to start one, start it.
    if (loaded.user && loaded.profile) {
      let target: string | null = null;
      let then: string | null = null;
      try {
        target = sessionStorage.getItem(REOPEN_KEY);
        then = sessionStorage.getItem(THEN_KEY);
        if (target) sessionStorage.removeItem(REOPEN_KEY);
        if (then) sessionStorage.removeItem(THEN_KEY);
      } catch { /* storage unavailable */ }
      if (target) {
        const id = target;
        setPicked(id);
        setSheet((s) => s ?? { kind: "listing", listingId: id, from: "elsewhere" });
      } else if (then === "create") {
        setSheet((s) => s ?? { kind: "create" });
      }
    }
  }, [notify, openLink]);
  const { data, invite, loading, error, warning, refresh, act: save } = useChow(onLoad);
  // Every change goes through here: a booking answer that saves for a real group is the moment notifications are offered.
  const act = useCallback<Act>(async (action, fields) => {
    const done = await save(action, fields);
    if (action === "rsvp.set" && typeof fields.groupId === "string" && !isDemoGroup(fields.groupId)) offerPush();
    return done;
  }, [save, offerPush]);

  const user = data?.user ?? null;
  const profile = data?.profile ?? null;
  const group = data?.groups.find((g) => g.id === wantedGroup) ?? data?.groups[0];
  const groupId = group?.id;
  // The group screen is showing (not the map, not onboarding).
  const shown: GroupState | null = user && profile && group && !discovering ? group : null;
  const week = group ? (weekPick && weekPick.groupId === group.id ? weekPick.week : defaultWeek(group)) : "";

  // A tapped notification, with the app already open: the service worker brings this window forward and says where
  // to go. Nothing reloads: the next load lands, then the link opens on what it brings.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const hear = (event: MessageEvent) => {
      const said = event.data as { type?: unknown; url?: unknown } | null;
      if (said?.type !== "chow:open" || typeof said.url !== "string") return;
      pendingLink.current = said.url;
      void refresh().catch(() => {});
    };
    navigator.serviceWorker.addEventListener("message", hear);
    return () => navigator.serviceWorker.removeEventListener("message", hear);
  }, [refresh]);

  // A device that wants notifications keeps getting them (see keepPushing): quietly, as loads land, and after a try
  // that failed, again as the app comes back into view, into focus or online.
  const pushKey = user ? data?.push?.key : undefined, pushHere = !!data?.push?.here;
  useEffect(() => (pushKey ? keepPushing(pushKey, pushHere) : undefined), [pushKey, pushHere]);

  useEffect(() => {
    loadMode();
    // Arrived by a password-reset link: the sheet is already open on it (see the sheet's first value); no invite prompt on top.
    if (new URLSearchParams(window.location.search).get("reset")) invitePrompted.current = true;
    // Moving an older account to email sign-in.
    if (new URLSearchParams(window.location.search).get("move") === "1") {
      invitePrompted.current = true;
      fetch(withBase("/api/auth") + "?legacy=1", { cache: "no-store" })
        .then((r) => r.json() as Promise<{ legacyName: string | null }>)
        .then((r) => { setLegacyName(r.legacyName); setSheet({ kind: "auth" }); })
        .catch(() => setAuthError("Couldn’t load your previous account. Please try moving it again."));
    }
  }, []);

  // Back from Stripe's pages, for chow+ and chow host (see goPlus): Stripe is asked how the account stands now, as its own
  // word to chow may not have landed yet, and the load after shows it. Thanks are said once, naming the one that is on.
  // Nothing is said on coming back from the portal or from a checkout left unpaid.
  // Paying finishes the tap: what a group's owner was doing when they left for Checkout because it needed chow host (see
  // PlusGate and the group form) is saved for them, once and only with chow host on, and a group made that way opens.
  // Refused (the price changed meanwhile, say), the server's words are said instead. However else they come back, it
  // is dropped.
  useEffect(() => {
    const back = takePlusReturn();
    if (!back) return;
    const then = takePlusThen();
    void syncPlus()
      .then(async (now) => {
        if (back !== "done" || !now.plus?.active || !now.plus.tier) return false;
        const name = TIER_NAME[now.plus.tier];
        if (!then || now.plus.tier !== "plusplus") { notify(`You’re on ${name}. Thank you!`); return false; }
        try {
          const done = await act(then.action, then.fields);
          notify(then.action === "group.create" ? `You’re on ${name}. Group started!` : `You’re on ${name}. Saved.`);
          if (then.action === "group.create" && done.groupId) { setWantedGroup(done.groupId); setDiscovering(false); setTab("week"); setSheet({ kind: "on-map", groupId: done.groupId }); }
        } catch (e) {
          notify(failure(e, `You’re on ${name}. That last change didn’t save, so please make it again.`));
        }
        // Saved or refused, that change loaded the app afresh itself (see useChow).
        return true;
      }, () => false)
      .then((loaded) => (loaded ? undefined : refresh()))
      .catch(() => {});
  }, [notify, refresh, act, setTab]);

  useEffect(() => {
    if (!groupId) return;
    try { localStorage.setItem(GROUP_KEY, groupId); } catch { /* storage unavailable */ }
  }, [groupId]);

  // A host said yes: the group shows up in the next refresh.
  useEffect(() => {
    if (!data?.user) return;
    const ids = new Set(data.groups.map((g) => g.id));
    const before = knownGroups.current;
    knownGroups.current = ids;
    if (!before) return;
    const fresh = data.groups.find((g) => !before.has(g.id) && g.ownerId !== data.user?.id);
    if (!fresh) return;
    if (before.size === 0) {
      notify(isDemoGroup(fresh.id) ? `You’ve joined ${fresh.name} in your practice space.` : `Good news: ${fresh.name} said yes. You’re in!`);
      setWantedGroup(fresh.id);
      setDiscovering(false);
      setTabState("week");
    } else {
      notify(isDemoGroup(fresh.id) ? "Practice group joined. Find it in Your groups." : `Good news: ${fresh.name} said yes. Find it in Your groups.`);
    }
    // In a real group now: the other moment notifications are offered.
    if (!isDemoGroup(fresh.id)) offerPush();
  }, [data, notify, offerPush]);

  // Chat: the newest message seen in this group, so the dock can show a dot for newer ones (see seenStore).
  const lastAny = group ? group.chat.reduce((m, x) => Math.max(m, x.at), 0) : 0;
  const lastOther = group && user ? group.chat.reduce((m, x) => (x.userId !== user.id && x.at > m ? x.at : m), 0) : 0;
  const deviceSeen = useSyncExternalStore(seenStore.subscribe, () => (groupId ? seenStore.read(groupId) : 0), () => 0);
  const seenAt = Math.max(deviceSeen, group?.chatSeen ?? 0);
  const onChat = !!shown && tab === "chat";
  useEffect(() => {
    if (!groupId || !onChat || !lastAny) return;
    seenStore.write(groupId, lastAny);
    // A real group's mark goes to the account, so another device's dot clears too; a practice group's stays here.
    if (!isDemoGroup(groupId) && lastAny > (group?.chatSeen ?? 0)) void markChatSeen(groupId, lastAny);
  }, [groupId, onChat, lastAny, group?.chatSeen]);

  const unread = !!shown && tab !== "chat" && lastOther > seenAt;
  // Something to do in Money now (a due line to pay, one to confirm, a night owed), never what's merely coming (see
  // moneyDue). Walks every week with money in it: once per load of the group, not once per render.
  const owes = useMemo(() => (shown && user ? moneyDue(shown, user.id, todayIn(shown)) : false), [shown, user]);
  const asks = shown && user ? isHostIn(shown, user.id) && shown.requests.some((r) => r.status === "pending") : false;

  const retry = () => { void refresh().catch(() => {}); };
  const selectGroup = (id: string) => { setWantedGroup(id); setDiscovering(false); setTab("week"); setSheet(null); };
  const openListing = (id: string, from: "discover" | "elsewhere") => { setPicked(id); setSheet({ kind: "listing", listingId: id, from }); };
  // Start a group from anywhere: sign in first if need be (and come back to this), then the household, then the group.
  const startGroup = () => {
    if (!user) {
      try { sessionStorage.setItem(THEN_KEY, "create"); } catch { /* storage unavailable */ }
      setSheet({ kind: "auth", start: "signup" });
    } else if (!profile) setSheet({ kind: "profile", next: { kind: "create" } });
    else setSheet({ kind: "create" });
  };
  const signedIn = () => {
    window.location.assign(withBase("/") + (invite ? "?invite=" + encodeURIComponent(invite) : ""));
  };
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setAuthError("");
    // This device's notifications go first, while it's still signed in to say which (chow drops them with the session anyway).
    try { await forgetPush(); await signOutEverywhere(data?.auth.firebase); window.location.assign(withBase("/")); }
    catch (e) { setAuthError(failure(e, "Couldn’t sign out. Try again.")); setSigningOut(false); }
  };
  const signedInAs = user ? (
    <p className="tiny center">
      {`Signed in as ${profile?.name || user.name}. `}
      <button type="button" className="linkbtn" onClick={() => void signOut()} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
    </p>
  ) : null;

  const pushOffer = shown && offering && !isDemoGroup(shown.id) && (
    <PushOffer pushKey={data?.push?.key} onCalendar={() => setTab("people")} onClose={() => setOffering(false)} />
  );
  let body: ReactNode;
  let viewKey: string;
  if (!data) {
    viewKey = "boot";
    body = (
      <section className="hello">
        <Mascot size={104} />
        <p className="sub" role="status">{error || "Getting dinner ready…"}</p>
        {error && (
          <button type="button" className="btn soft" onClick={retry} disabled={loading}>
            {loading ? "Trying again…" : "Try again"}
          </button>
        )}
      </section>
    );
  } else if (!user && !discovering) {
    viewKey = "landing";
    body = (
      <Landing data={data} onFind={() => setDiscovering(true)} onSignIn={() => setSheet({ kind: "auth" })} onCreate={startGroup}
        onOpenListing={(id) => openListing(id, "elsewhere")} onInviteCode={() => setSheet({ kind: "invite-code" })} />
    );
  } else if (!user) {
    viewKey = "find-out";
    body = (
      <Discovery data={data} selectedId={picked} onOpen={(id) => openListing(id, "discover")}
        onBack={() => setDiscovering(false)} backLabel="Back to the welcome page"
        onCreate={startGroup} onProfile={() => setSheet({ kind: "auth" })}
        onSignIn={() => setSheet({ kind: "auth" })} onInviteCode={() => setSheet({ kind: "invite-code" })} />
    );
  } else if (!profile) {
    viewKey = "welcome";
    body = (
      <Welcome data={data} footer={signedInAs} save={async (fields) => {
        await act("profile.save", fields);
      }} />
    );
  } else if (!shown) {
    viewKey = "find";
    body = (
      <>
        <Discovery data={data} selectedId={picked} onOpen={(id) => openListing(id, "discover")}
          onBack={group ? () => setDiscovering(false) : undefined} backLabel={group ? `Back to ${group.name}` : undefined}
          greeting={group ? undefined : `${greet()}, ${householdNames(profile.diners)}`}
          onCreate={startGroup} onProfile={() => setSheet({ kind: "profile" })}
          onSignIn={() => setSheet({ kind: "auth" })} onInviteCode={() => setSheet({ kind: "invite-code" })} />
        {!group && signedInAs}
      </>
    );
  } else {
    const g = shown;
    const uid = user.id;
    viewKey = g.id + ":" + tab;
    const title = tab === "week" ? `${greet()}, ${householdNames(profile.diners)}` : TABS.find((t) => t.id === tab)?.label ?? "";
    const openCook = (date: string) => {
      const m = g.dinners.find((d) => d.date === date);
      setSheet(m ? { kind: "cook", groupId: g.id, date, mealId: m.id } : { kind: "cook", groupId: g.id, date });
    };
    const onMeal = (meal: { id: string }, focus?: "take" | "cook") =>
      setSheet(focus ? { kind: "meal", groupId: g.id, mealId: meal.id, focus } : { kind: "meal", groupId: g.id, mealId: meal.id });
    const onWeek = (w: string) => setWeekPick({ groupId: g.id, week: w });
    const onSpots = (w: string) => setSheet({ kind: "spots", groupId: g.id, week: w });
    body = (
      <>
        <div className="spread hdr">
          <div className="col">
            <span className="kicker">{g.name}</span>
            <h1 className="h1">{title}</h1>
          </div>
          <div className="hdr-actions">
            <button type="button" className="me-btn" aria-label="Your household, character, colour and light or dark" onClick={() => setSheet({ kind: "profile" })}>
              <Avatar mascot={profile.mascot} color={profile.color} />
            </button>
            <button type="button" className="iconbtn lg" aria-label="Your groups, and finding more on the map" onClick={() => setSheet({ kind: "groups" })}>
              <Icon name="swap" size={20} />
            </button>
          </div>
        </div>
        {isDemoGroup(g.id) && <p className="tiny well" role="note">Practice space. Nothing here is real.</p>}
        {tab === "week" ? (
          <WeekView pushOffer={pushOffer} group={g} userId={uid} week={week} onWeek={onWeek} act={act} onMeal={onMeal} onCook={openCook} onSpots={onSpots}
            onCant={(meal) => setSheet({ kind: "cant", groupId: g.id, mealId: meal.id })}
            onAsk={(date) => setSheet({ kind: "ask", groupId: g.id, date })}
            onMenu={(w) => setSheet({ kind: "menu", groupId: g.id, week: w })} onPeople={() => setTab("people")}
            onProfile={() => setSheet({ kind: "profile" })} onMoney={() => setTab("money")}
            onPlan={() => setSheet({ kind: "plan", groupId: g.id })} />
        ) : tab === "chat" ? (
          <ChatView group={g} userId={uid} onMeal={onMeal} />
        ) : tab === "money" ? (
          <MoneyView group={g} userId={uid} act={act} week={week} onWeek={onWeek} onSpots={onSpots} />
        ) : (
          <>
            <PeopleView group={g} userId={uid} act={act}
              onSettings={() => setSheet({ kind: "settings", groupId: g.id })}
              onProfile={() => setSheet({ kind: "profile" })}
              onRecipes={(id) => setSheet({ kind: "recipes", id })}
              onNewRecipe={(make) => setSheet({ kind: "recipes", make })}
              onAddLocation={() => setSheet({ kind: "location", groupId: g.id })}
              onPlan={() => setSheet({ kind: "plan", groupId: g.id })} onSpots={(w) => onSpots(w)}
              onCook={openCook} calendar={isDemoGroup(g.id) ? undefined : data.calendar}
              onLeft={() => { setWantedGroup(null); setTab("week"); setSheet(null); }} />
            {signedInAs}
          </>
        )}
      </>
    );
  }

  // React detaches the old main before mounting the next tab. Keep positions for this session only.
  // Chat manages its own scroll anchor as older messages arrive.
  const positions = useRef(new Map<string, number>());
  const scrollKey = shown && tab !== "chat" ? viewKey : null;
  const rememberPosition = useCallback((main: HTMLElement | null) => {
    if (!main || !scrollKey) return;
    main.scrollTop = positions.current.get(scrollKey) ?? 0;
    return () => { positions.current.set(scrollKey, main.scrollTop); };
  }, [scrollKey]);

  const world = shown ? TABS.find((t) => t.id === tab)?.world ?? "yolk" : "yolk";
  const phoneStyle = { ...worldVars(world), ...accentVars(profile?.color || "yolk") };

  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <ToastProvider value={notify}>
        <PlusProvider value={data?.plus}>
          <div className="stage">
            <div className={"phone " + (viewKey === "landing" ? "front" : shown ? "member" : "visitor")} style={phoneStyle}>
              <main key={viewKey} ref={rememberPosition} className={"scr rise " + (shown ? (tab === "chat" ? "chatting" : tab) : "noTab " + viewKey)}>
                {data && warning && (
                  <div className="banner bad" role="status">
                    <Icon name="refresh" size={20} />
                    <span>{warning}</span>
                    <div className="acts"><button type="button" className="btn soft mini" onClick={retry}>Refresh</button></div>
                  </div>
                )}
                {tab !== "week" && pushOffer}
                {body}
                {authError && <p className="err" role="alert">{authError}</p>}
              </main>
              {shown && (
                <>
                  <div className="dockfade" aria-hidden="true" />
                  <nav className="dock" aria-label="Group sections">
                    {TABS.map((t) => {
                      const dot = (t.id === "chat" && unread) || (t.id === "money" && owes) || (t.id === "people" && asks);
                      const extra = t.id === "chat" && unread ? ", new messages" : t.id === "people" && asks ? ", requests to review" : t.id === "money" && owes ? ", something to settle" : "";
                      return (
                        <button key={t.id} type="button" className={tab === t.id ? "on" : undefined} aria-current={tab === t.id ? "page" : undefined}
                          aria-label={extra ? t.label + extra : undefined} onClick={() => setTab(t.id)}>
                          <Icon name={t.icon} size={21} />
                          <span>{t.label}</span>
                          {dot ? <i className="badge" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                  </nav>
                </>
              )}
              {shown && tab === "chat" && <ChatComposer key={shown.id} group={shown} act={act} />}
              {data && (
                <AppSheets sheet={sheet} data={data} invite={invite} act={act} onSheet={setSheet} onSelectGroup={selectGroup}
                  legacyName={legacyName} onSignedIn={signedIn} currentGroupId={shown?.id ?? null}
                  onDiscover={() => setDiscovering(true)} onSignOut={() => void signOut()} signingOut={signingOut}
                  onSignInFor={(id) => { try { sessionStorage.setItem(REOPEN_KEY, id); } catch { /* storage unavailable */ } }} />
              )}
              <div key={toast?.id ?? 0} className={"toast" + (shown ? (tab === "chat" ? " high" : "") : " low")} aria-hidden="true">{toast?.text ?? ""}</div>
              <div className="sr" role="status" aria-live="polite">{toast?.text ?? ""}</div>
            </div>
          </div>
        </PlusProvider>
      </ToastProvider>
    </div>
  );
}

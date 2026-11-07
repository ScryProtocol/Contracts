"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import AppSheets, { type SheetState } from "./components/app-sheets";
import Discovery from "./components/discovery";
import { loadMode } from "./components/group-sheets";
import { Icon, type IconName } from "./components/icons";
import { defaultWeek, greet, householdNames, isHostIn, type CoverPrefer } from "./components/kit";
import { Landing, Welcome } from "./components/landing";
import PeopleView from "./components/people-view";
import { ChatComposer, ChatView, MoneyView } from "./components/social-views";
import { Avatar, Mascot, ToastProvider, accentVars, worldVars } from "./components/ui";
import WeekView from "./components/week-view";
import { ledger, ledgerWeeks, pendingTurns } from "./lib/calculations";
import { useChow } from "./lib/use-chow";
import { authRequest } from "./lib/auth-client";
import { withBase } from "./lib/base-path";
import { isDemoGroup } from "./lib/demo-groups";
import type { Color, GroupState } from "./lib/types";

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
const seenKey = (id: string) => "chow.seen." + id;
const isTab = (v: unknown): v is Tab => v === "week" || v === "chat" || v === "money" || v === "people";

/** Money still to confirm, or cooking nights this household still owes. */
function unsettled(group: GroupState, uid: string): boolean {
  return pendingTurns(group, uid).length > 0
    || ledgerWeeks(group).some((w) => ledger(group, w).some((l) => (l.from === uid || l.to === uid) && !l.received));
}

export default function ChowClient() {
  const { data, invite, loading, error, warning, refresh, act } = useChow();
  const [wantedGroup, setWantedGroup] = useState<string | null>(null);
  const [tab, setTabState] = useState<Tab>("week");
  const [weekPick, setWeekPick] = useState<{ groupId: string; week: string } | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [legacyName, setLegacyName] = useState<string | null>(null);
  const [authError, setAuthError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [seen, setSeen] = useState<{ groupId: string; at: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const invitePrompted = useRef(false);
  const knownGroups = useRef<Set<string> | null>(null);

  const user = data?.user ?? null;
  const profile = data?.profile ?? null;
  const group = data?.groups.find((g) => g.id === wantedGroup) ?? data?.groups[0];
  const groupId = group?.id;
  // The group screen is showing (not the map, not onboarding).
  const shown: GroupState | null = user && profile && group && !discovering ? group : null;
  const week = group ? (weekPick && weekPick.groupId === group.id ? weekPick.week : defaultWeek(group)) : "";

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

  useEffect(() => {
    loadMode();
    try {
      setWantedGroup(localStorage.getItem(GROUP_KEY));
      const t = localStorage.getItem(TAB_KEY);
      if (isTab(t)) setTabState(t);
    } catch { /* storage unavailable */ }
    // Moving an older account to email sign-in.
    if (new URLSearchParams(window.location.search).get("move") === "1") {
      invitePrompted.current = true;
      fetch(withBase("/api/auth") + "?legacy=1", { cache: "no-store" })
        .then((r) => r.json() as Promise<{ legacyName: string | null }>)
        .then((r) => { setLegacyName(r.legacyName); setSheet({ kind: "auth" }); })
        .catch(() => setAuthError("Couldn’t load your previous account. Please try moving it again."));
    }
  }, []);

  useEffect(() => {
    if (!groupId) return;
    try { localStorage.setItem(GROUP_KEY, groupId); } catch { /* storage unavailable */ }
  }, [groupId]);

  // An invite link opens that group's sheet once. Later refreshes must not reopen it after it's closed.
  useEffect(() => {
    if (!data || invitePrompted.current || !invite) return;
    if (data.user && !data.profile) return; // household first; this runs again once it's saved
    invitePrompted.current = true;
    const g = data.inviteGroup;
    if (!g) { notify("That invite link didn’t open a group. Ask the host for a fresh one."); return; }
    if (g.relationship === "member") { setWantedGroup(g.id); setDiscovering(false); return; }
    setPicked(g.id);
    setSheet({ kind: "listing", listingId: g.id, from: "invite" });
  }, [data, invite, notify]);

  // After signing in from a group's sheet, come straight back to that group.
  useEffect(() => {
    if (!data?.user || !data.profile) return;
    let target: string | null = null;
    try {
      target = sessionStorage.getItem(REOPEN_KEY);
      if (target) sessionStorage.removeItem(REOPEN_KEY);
    } catch { /* storage unavailable */ }
    if (!target) return;
    const id = target;
    setPicked(id);
    setSheet((s) => s ?? { kind: "listing", listingId: id, from: "elsewhere" });
  }, [data]);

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
  }, [data, notify]);

  // Chat: remember the newest message seen per group, so the dock can show a dot.
  const lastAny = group ? group.chat.reduce((m, x) => Math.max(m, x.at), 0) : 0;
  const lastOther = group && user ? group.chat.reduce((m, x) => (x.userId !== user.id && x.at > m ? x.at : m), 0) : 0;
  useEffect(() => {
    if (!groupId) return;
    let at = 0;
    try { at = Number(localStorage.getItem(seenKey(groupId))) || 0; } catch { /* storage unavailable */ }
    setSeen({ groupId, at });
  }, [groupId]);
  const onChat = !!shown && tab === "chat";
  useEffect(() => {
    if (!groupId || !onChat || !lastAny) return;
    try { localStorage.setItem(seenKey(groupId), String(lastAny)); } catch { /* storage unavailable */ }
    setSeen({ groupId, at: lastAny });
  }, [groupId, onChat, lastAny]);

  const unread = !!shown && tab !== "chat" && seen?.groupId === shown.id && lastOther > seen.at;
  const owes = shown && user ? unsettled(shown, user.id) : false;
  const asks = shown && user ? isHostIn(shown, user.id) && shown.requests.some((r) => r.status === "pending") : false;

  const retry = () => { void refresh().catch(() => {}); };
  const selectGroup = (id: string) => { setWantedGroup(id); setDiscovering(false); setTab("week"); setSheet(null); };
  const openListing = (id: string, from: "discover" | "elsewhere") => { setPicked(id); setSheet({ kind: "listing", listingId: id, from }); };
  const signedIn = () => {
    window.location.assign(withBase("/") + (invite ? "?invite=" + encodeURIComponent(invite) : ""));
  };
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setAuthError("");
    try { await authRequest("logout"); window.location.assign(withBase("/")); }
    catch (e) { setAuthError(e instanceof Error ? e.message : "Couldn’t sign out. Try again."); setSigningOut(false); }
  };
  const signedInAs = user ? (
    <p className="tiny center">
      {`Signed in as ${profile?.name || user.name}. `}
      <button type="button" className="linkbtn" onClick={() => void signOut()} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
    </p>
  ) : null;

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
      <Landing data={data} onFind={() => setDiscovering(true)} onSignIn={() => setSheet({ kind: "auth" })}
        onOpenListing={(id) => openListing(id, "elsewhere")} onInviteCode={() => setSheet({ kind: "invite-code" })} />
    );
  } else if (!user) {
    viewKey = "find-out";
    body = (
      <Discovery data={data} selectedId={picked} onOpen={(id) => openListing(id, "discover")}
        onBack={() => setDiscovering(false)} backLabel="Back to the welcome page"
        onCreate={() => setSheet({ kind: "auth" })} onProfile={() => setSheet({ kind: "auth" })}
        onSignIn={() => setSheet({ kind: "auth" })} onInviteCode={() => setSheet({ kind: "invite-code" })} />
    );
  } else if (!profile) {
    viewKey = "welcome";
    body = (
      <Welcome data={data} footer={signedInAs} save={async (fields) => {
        await act("profile.save", fields);
        notify("Lovely to meet you.");
      }} />
    );
  } else if (!shown) {
    viewKey = "find";
    body = (
      <>
        <Discovery data={data} selectedId={picked} onOpen={(id) => openListing(id, "discover")}
          onBack={group ? () => setDiscovering(false) : undefined} backLabel={group ? `Back to ${group.name}` : undefined}
          greeting={group ? undefined : `${greet()}, ${householdNames(profile.diners)}`}
          onCreate={() => setSheet({ kind: "create" })} onProfile={() => setSheet({ kind: "profile" })}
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
    const onMeal = (meal: { id: string }, focus?: "take") =>
      setSheet(focus ? { kind: "meal", groupId: g.id, mealId: meal.id, focus } : { kind: "meal", groupId: g.id, mealId: meal.id });
    const onWeek = (w: string) => setWeekPick({ groupId: g.id, week: w });
    const onSpots = (w: string, prefer?: CoverPrefer) => setSheet({ kind: "spots", groupId: g.id, week: w, prefer });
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
        {isDemoGroup(g.id) && <p className="tiny well" role="note">Private practice space · saved on this device. No real meals, messages or payments.</p>}
        {tab === "week" ? (
          <WeekView group={g} userId={uid} week={week} onWeek={onWeek} act={act} onMeal={onMeal} onCook={openCook} onSpots={onSpots}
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

  const world = shown ? TABS.find((t) => t.id === tab)?.world ?? "yolk" : "yolk";
  const phoneStyle = { ...worldVars(world), ...accentVars(profile?.color || "yolk") };

  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <ToastProvider value={notify}>
        <div className="stage">
          <div className="phone" style={phoneStyle}>
            <main key={viewKey} className={"scr rise" + (shown ? (tab === "chat" ? " chatting" : "") : " noTab")}>
              {data && warning && (
                <div className="banner bad" role="status">
                  <Icon name="refresh" size={20} />
                  <span>{warning}</span>
                  <div className="acts"><button type="button" className="btn soft mini" onClick={retry}>Refresh</button></div>
                </div>
              )}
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
      </ToastProvider>
    </div>
  );
}

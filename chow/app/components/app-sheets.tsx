"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Bootstrap, GroupState, Dinner, Venue } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { monday } from "../lib/calculations";
import { getCookLocation } from "../lib/cook-location";
import { Sheet, Simmer, useToast } from "./ui";
import { Icon } from "./icons";
import ProfileForm from "./profile-form";
import { ListingDetail, allListings } from "./discovery";
import GroupForm from "./group-form";
import HotspotMap from "./hotspot-map";
import { publicGroup } from "../lib/domain";
import MealForm from "./meal-form";
import MealDetail from "./meal-detail";
import CantMakeIt from "./cant-make-it";
import DayRequest from "./day-request";
import PlanSheet from "./usual-week";
import LocationFields, { type LocationDraft } from "./location-fields";
import EmailAuth from "./email-auth";
import { withBase } from "../lib/base-path";
import { AccountCare } from "./account-care";
import { CoverSheet, GroupsSheet, InviteCodeSheet, MenuSheet, ModePicker } from "./group-sheets";
import { TIER_NAME } from "../lib/plus-tiers";
import { PlusCare } from "./plus";
import { PushSwitch } from "./push";
import { RecipeLibrary, type RecipeMake } from "./saved-recipes";
import { bookTitle } from "../lib/recipe-book";
import { dayName, failure, householdNames, isHostIn, todayIn, memberOf, shortDate } from "./kit";

export type SheetState =
  | { kind: "discovery" | "groups" | "create" | "invite-code" }
  /** `reset`: the token from a password-reset link, to open on choosing a new password. */
  | { kind: "auth"; reset?: string; start?: "signup" }
  | { kind: "recipes"; id?: string; make?: RecipeMake }
  | { kind: "profile"; next?: SheetState }
  /** "on-map": a new group's own last step, whether neighbours find it on the map (see ListOnMap). */
  | { kind: "settings" | "location" | "plan" | "on-map"; groupId: string }
  | { kind: "meal"; groupId: string; mealId: string; focus?: "take" | "cook" }
  /** Can't make a night you cook: swap with someone, or release the night. */
  | { kind: "cant"; groupId: string; mealId: string }
  | { kind: "cook"; groupId: string; date: string; mealId?: string }
  | { kind: "ask"; groupId: string; date: string }
  | { kind: "listing"; listingId: string; from?: "discover" | "invite" | "elsewhere" }
  | { kind: "spots"; groupId: string; week: string }
  | { kind: "menu"; groupId: string; week: string };

type Props = {
  sheet: SheetState | null;
  data: Bootstrap;
  invite: string;
  act: Act;
  onSheet: (s: SheetState | null) => void;
  onSelectGroup: (id: string) => void;
  legacyName?: string | null;
  onSignedIn: () => void;
  /** The group on screen, for the groups sheet. */
  currentGroupId?: string | null;
  /** Show the Find your table screen. */
  onDiscover?: () => void;
  onSignOut?: () => void;
  signingOut?: boolean;
  /** Remember which group to reopen after signing in. */
  onSignInFor?: (listingId: string) => void;
};

type View = [title: string, body: ReactNode, lead?: ReactNode];
/** A sheet: its title, its body, and a line beneath the title. */
const view = (title: string, body: ReactNode, lead?: ReactNode): View => [title, body, lead];

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

function Note({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="form">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Simmer size={48} />
        <p className="sub">{text}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * A new group's last step, on its own: whether neighbours find it on the map, with the soft patch exactly as they would
 * see it (see publicGroup), or only by its invite link. The group is already open underneath; settings can change this
 * any time.
 */
function ListOnMap({ group, userId, act, done }: { group: GroupState; userId: string; act: Act; done: () => void }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const shown = publicGroup(group, userId);
  async function list() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await act("group.update", { groupId: group.id, listed: true });
      notify(`${group.name} is on the map. Neighbours can find it and ask to join.`);
      done();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
      setBusy(false);
    }
  }
  return (
    <div className="form">
      <p className="sub">Neighbours would see the name, your few words, the dinner nights, who it’s for, what it cooks, the spot price and a soft patch around {group.area}.</p>
      {shown.locations.length > 0 && (
        <HotspotMap still height={150} selectedId={group.id} label={`Rough area of ${group.name}, as people outside the group would see it`}
          groups={[{ id: group.id, name: group.name, color: group.color, locations: shown.locations }]} />
      )}
      <div className="col" style={{ gap: 10 }}>
        <button type="button" className="btn primary wide" disabled={busy} onClick={() => void list()}>{busy ? "Saving…" : "Show it on the map"}</button>
        <button type="button" className="btn ghost wide" disabled={busy} onClick={done}>Keep it invite only</button>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

function AddLocation({ groupId, mine, act, close }: { groupId: string; mine?: Venue; act: Act; close: () => void }) {
  const notify = useToast();
  const hintId = useId();
  const [value, setValue] = useState<LocationDraft | null>(null);
  const [useIt, setUseIt] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Your first location always becomes your cook location; after that it's your choice.
  const makeDefault = !mine || useIt;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    if (!value || !Number.isFinite(value.lat) || !Number.isFinite(value.lng)
      || !filled(value.name) || !filled(value.address) || !filled(value.area)) {
      setError("Add the location’s name and full address, then search for the neighbourhood and pick a match.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await act("venue.add", { ...value, name: value.name.trim(), address: value.address.trim(), groupId, makeDefault });
      notify(makeDefault ? `${value.name.trim()} added as your cook location.` : `${value.name.trim()} added.`);
      close();
    } catch (err) {
      setError(failure(err, "That location couldn’t be saved. Please try again."));
      setPending(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <LocationFields value={value} onChange={setValue} disabled={pending} />
      <label className={makeDefault ? "opt wide on" : "opt wide"}>
        <input type="checkbox" checked={makeDefault} disabled={pending || !mine} aria-describedby={mine ? undefined : hintId}
          onChange={(e) => setUseIt(e.target.checked)} />
        <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={makeDefault ? "check" : "home"} size={18} /></span>
        <span className="col" style={{ minWidth: 0 }}>
          <b>Use as my cook location</b>
          {!mine && <span id={hintId} className="tiny">It’s your first one.</span>}
        </span>
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button type="submit" className="btn primary wide" disabled={pending}>{pending ? "Saving…" : "Add cook location"}</button>
        <button type="button" className="btn ghost wide" onClick={close} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}

export default function AppSheets({ sheet, data, invite, act, onSheet, onSelectGroup, legacyName, onSignedIn, currentGroupId = null, onDiscover, onSignOut, signingOut = false, onSignInFor }: Props) {
  const notify = useToast();
  const dismissGroup = useRef<(() => boolean) | null>(null);
  const close = () => onSheet(null);
  const dismiss = () => {
    if (dismissGroup.current) return dismissGroup.current();
    close();
    return true;
  };
  // One history entry for the whole sheet, including steps and replacements. Never put form data in history.
  const back = useEffectEvent(dismiss);
  const open = !!sheet;
  const pushed = useRef(false);
  useEffect(() => {
    if (!open) {
      if (pushed.current && history.state?.chowSheet) history.back();
      pushed.current = false;
      return;
    }
    const mark = () => {
      history.pushState({ ...history.state, chowSheet: true }, "");
      pushed.current = true;
    };
    if (!history.state?.chowSheet) mark();
    else pushed.current = true;
    const onPop = () => {
      if (history.state?.chowSheet) return;
      pushed.current = false;
      if (!back()) mark();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);
  if (!sheet) return null;
  const s = sheet;
  const userId = data.user?.id;
  const partySize = data.profile?.diners.length || 1;
  const groupId = "groupId" in s ? s.groupId : "";
  const mealId = ("mealId" in s && s.mealId) || "";
  // Same record keeps the same key, so drafts survive background refreshes but reset per record.
  const key = [s.kind, groupId, mealId, s.kind === "cook" || s.kind === "ask" ? s.date : "", s.kind === "listing" ? s.listingId : "", "week" in s ? s.week : ""].join(":");
  const signOut = onSignOut ?? (() => {});

  function content(): View {
    if (s.kind === "auth") return view("Your chow account", <EmailAuth invite={invite} legacyName={legacyName} reset={s.reset} onDone={onSignedIn} firebase={data.auth.firebase} move={!!data.auth.move} start={s.start} />);
    if (s.kind === "invite-code") return view("Have an invite?", <InviteCodeSheet onClose={close} />);
    if (s.kind === "listing") {
      const listing = allListings(data).find((g) => g.id === s.listingId);
      if (!listing) {
        return view("No longer available", (
          <Note text="This group isn’t on the map any more.">
            <button type="button" className="btn primary wide" onClick={close}>Close</button>
          </Note>
        ));
      }
      const back: SheetState = { kind: "listing", listingId: listing.id, from: s.from ?? "elsewhere" };
      return view(listing.name, (
        <ListingDetail listing={listing} data={data} invite={invite} act={act} showMap={s.from !== "discover"}
          onOpenGroup={onSelectGroup}
          onSignIn={() => { onSignInFor?.(listing.id); onSheet({ kind: "auth", start: "signup" }); }}
          onProfile={() => onSheet({ kind: "profile", next: back })} />
      ));
    }
    if (!userId) {
      return view("Sign in to continue", (
        <div className="form">
          <button type="button" className="btn primary wide" onClick={() => onSheet({ kind: "auth" })}>Sign in or create an account</button>
          <button type="button" className="btn ghost wide" onClick={close}>Not now</button>
        </div>
      ));
    }
    // The recipe book belongs to the account, not a group, so it opens from the People tab, on one recipe, on making a
    // new one or on its contents, as well as from a dinner's form. It's titled for its household, as its cover is.
    if (s.kind === "recipes") {
      const owner = { names: householdNames(data.profile?.diners ?? []), color: data.profile?.color, mascot: data.profile?.mascot };
      return view(bookTitle(owner.names), <RecipeLibrary start={s.id} make={s.make} owner={owner} />);
    }
    if (s.kind === "discovery" || s.kind === "groups") return view("Your groups", (
      <GroupsSheet data={data} currentId={currentGroupId} onSelect={onSelectGroup}
        onDiscover={() => { close(); onDiscover?.(); }}
        onCreate={() => onSheet(data.profile ? { kind: "create" } : { kind: "profile" })}
        onInviteCode={() => onSheet({ kind: "invite-code" })}
        onOpenListing={(id) => onSheet({ kind: "listing", listingId: id, from: "elsewhere" })}
        onSignOut={signOut} signingOut={signingOut} />
    ));
    if (s.kind === "profile") {
      const next = s.next ?? (!data.profile && data.inviteGroup && data.inviteGroup.relationship !== "member"
        ? { kind: "listing" as const, listingId: data.inviteGroup.id, from: "invite" as const } : null);
      return view(data.profile ? "Your household" : "Who’s eating?", (
        <>
          <ProfileForm onboarding={!data.profile} profile={data.profile} hasGroups={data.groups.length > 0} userName={data.user?.name || ""}
            save={async (fields) => {
              await act("profile.save", fields);
              if (!next && data.profile) notify("Saved. Everyone sees the update.");
              onSheet(next);
            }} onCancel={() => onSheet(s.next ?? null)} />
          <section className="well" aria-label="This device">
            <ModePicker />
            <PushSwitch pushKey={data.push?.key} />
            {onSignOut && (
              <button type="button" className="btn ghost mini" disabled={signingOut} onClick={signOut}>
                <Icon name="logout" size={15} stroke={2.3} /> {signingOut ? "Signing out…" : "Sign out"}
              </button>
            )}
          </section>
          {data.profile && data.plus && <PlusCare plus={data.plus} />}
          {data.profile && data.user && (
            <AccountCare ownsGroups={data.groups.some((g) => g.ownerId === userId)} email={data.user.email} plus={data.plus?.active && data.plus.tier ? TIER_NAME[data.plus.tier] : ""}
              firebase={data.user.signIn === "firebase" ? data.auth.firebase : undefined} onDeleted={() => window.location.assign(withBase("/"))} />
          )}
        </>
      ));
    }
    if (!data.profile) return view("Who’s eating?", (
      <Note text="Groups need to know who’s eating.">
        <button type="button" className="btn primary wide" onClick={() => onSheet({ kind: "profile" })}>Set up your household</button>
        <button type="button" className="btn ghost wide" onClick={close}>Not now</button>
      </Note>
    ));
    if (s.kind === "create") return view("Start a group", (
      <GroupForm dismissRef={dismissGroup} partySize={partySize} onCancel={close} save={async (fields) => {
        const r = await act("group.create", fields);
        // The group opens underneath, and one last question sits on top: on the map, or by invite only.
        if (r.groupId) { onSelectGroup(r.groupId); onSheet({ kind: "on-map", groupId: r.groupId }); } else close();
      }} />
    ));

    const group: GroupState | undefined = data.groups.find((g) => g.id === groupId);
    const meal: Dinner | undefined = mealId ? group?.dinners.find((d) => d.id === mealId) : undefined;
    const gone = view("No longer available", (
      <Note text="This was removed, or you’re no longer part of this group.">
        <button type="button" className="btn primary wide" onClick={close}>Close</button>
      </Note>
    ));
    if (!group || (mealId && !meal)) return gone;

    if (s.kind === "settings") return view("Group settings", (
      <GroupForm dismissRef={dismissGroup} group={group} owner={group.ownerId === userId} partySize={partySize} onCancel={close} save={async (fields) => {
        await act("group.update", { ...fields, groupId: group.id });
        notify("Group settings saved.");
        close();
      }} />
    ));
    if (s.kind === "on-map") return view("Show it on the map?", (
      <ListOnMap group={group} userId={userId} act={act} done={close} />
    ), `${group.name} is ready.`);
    if (s.kind === "location") return view("Add a cook location", <AddLocation groupId={group.id} mine={getCookLocation(group, userId)} act={act} close={close} />);
    if (s.kind === "plan") return view("Your usual week", (
      <PlanSheet key={group.id} group={group} userId={userId} act={act} onClose={close} onAddLocation={() => onSheet({ kind: "location", groupId: group.id })} />
    ));
    if (s.kind === "spots") return view(`Can’t cook? · week of ${shortDate(s.week)}`, (
      <CoverSheet group={group} userId={userId} week={s.week} act={act} onClose={close} />
    ));
    if (s.kind === "menu") return view("The week’s menu", <MenuSheet group={group} userId={userId} week={s.week} onClose={close} />);
    if (s.kind === "ask") return view(`Dinner on ${dayName(s.date)}, ${shortDate(s.date)}`, (
      <DayRequest key={s.date} group={group} userId={userId} date={s.date} act={act} onClose={close} />
    ));
    if (s.kind === "cook") {
      const existing = meal ?? group.dinners.find((d) => d.date === s.date);
      const replacing = existing?.replacing;
      if (existing && replacing) {
        // Given up and waiting for a replacement cook: anyone takes it over here, choosing the menu and the place, and
        // reviewing its times and seats, for everyone already booked. Only once it's saved are they its cook.
        return view(`Take over ${dayName(existing.date)}, ${shortDate(existing.date)}`, (
          <MealForm key={`${existing.id}:${replacing.at}`} group={group} date={existing.date} meal={existing} userId={userId} act={act} onCancel={close} save={async (fields) => {
            await act("meal.accept", { ...fields, groupId: group.id, asked: replacing.at });
            notify(`You’re cooking ${dayName(existing.date)} now, for everyone booked.`);
            close();
          }} />
        ));
      }
      const mayEdit = !!existing && (existing.cookId === userId || isHostIn(group, userId));
      if (existing && !mayEdit) {
        const who = householdNames(memberOf(group, existing.cookId)?.diners ?? []) || "Someone";
        return view(`${dayName(s.date)} is taken`, (
          <Note text={`${who} just claimed ${dayName(s.date)}.`}>
            <button type="button" className="btn primary wide" onClick={() => onSheet({ kind: "meal", groupId: group.id, mealId: existing.id })}>See their dinner</button>
            <button type="button" className="btn ghost wide" onClick={close}>Close</button>
          </Note>
        ));
      }
      if (!existing && s.date < todayIn(group)) return view("That night has passed", (
        <Note text="Past nights can’t be claimed.">
          <button type="button" className="btn primary wide" onClick={close}>Close</button>
        </Note>
      ));
      return view(existing ? `Edit ${dayName(existing.date)}` : `Cook ${dayName(s.date)}, ${shortDate(s.date)}`, (
        <MealForm key={existing?.id ?? "new"} group={group} date={s.date} meal={existing} userId={userId} act={act} onCancel={close} save={async (fields) => {
          await act("meal.save", { ...fields, groupId: group.id });
          notify(existing ? `${dayName(s.date)} is updated.` : `You’re cooking ${dayName(s.date)}!`);
          close();
        }} />
      ));
    }
    if (s.kind === "cant" && meal) return view(`Can’t make ${dayName(meal.date)}?`, (
      <CantMakeIt group={group} meal={meal} userId={userId} act={act} onClose={close} />
    ));
    return meal ? view(`${dayName(meal.date)}’s dinner`, (
      <MealDetail group={group} meal={meal} userId={userId} act={act} onClose={close} focus={s.kind === "meal" ? s.focus : undefined}
        onEdit={() => onSheet({ kind: "cook", groupId: group.id, date: meal.date, mealId: meal.id })}
        onSpots={() => onSheet({ kind: "spots", groupId: group.id, week: monday(meal.date) })}
        onOwe={() => onSheet({ kind: "ask", groupId: group.id, date: meal.date })}
        onCant={() => onSheet({ kind: "cant", groupId: group.id, mealId: meal.id })} />
    )) : gone;
  }

  const [title, body, lead] = content();
  return <Sheet key={key} title={title} lead={lead} onClose={dismiss}>{body}</Sheet>;
}

"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { Color, MascotId, Profile } from "../lib/types";
import { MASCOTS, MASCOT_IDS, mascotId } from "../lib/mascots";
import { PAY_STARTS, payLinks } from "../lib/pay-link";
import { Icon } from "./icons";
import { Avatar, Household } from "./ui";
import { COLORS, COLOR_NAME, failure, householdNames, joinAnd } from "./kit";

type Props = {
  profile: Profile | null;
  hasGroups: boolean;
  onboarding?: boolean;
  userName: string;
  save: (fields: Record<string, unknown>) => Promise<void>;
  onCancel?: () => void;
};

type DraftDiner = { id?: string; name: string; diet: string };

const NAME_MAX = 60;
const DIET_MAX = 500;
const PAY_MAX = 120;

/**
 * `note` with `start` (what a provider's link starts with, see PAY_STARTS) at its end, ready for a name: after whatever
 * it says already, as one more way to pay. A start left unfinished there, this one or another, gives way to it, so a
 * second tap changes which rather than piling them up.
 */
function withStart(note: string, start: string): string {
  const said = note.trimEnd();
  const open = PAY_STARTS.find((p) => said.toLowerCase().endsWith(p.start));
  const kept = (open ? said.slice(0, -open.start.length) : said).trimEnd();
  return kept ? `${kept}${/(?:[,;/]|\bor)$/i.test(kept) ? " " : ", "}${start}` : start;
}

// Keep two draft rows at all times so flipping Just me / Two of us never discards typing.
function seedDiners(profile: Profile | null, userName: string): DraftDiner[] {
  const [first, second] = profile?.diners ?? [];
  const seed = userName.includes("@") || userName === "Your household" ? "" : userName.trim().slice(0, NAME_MAX); // never prefill an email address
  return [
    first ? { ...first } : { name: seed, diet: "" },
    second ? { ...second } : { name: "", diet: "" },
  ];
}

export default function ProfileForm({ profile, hasGroups, userName, save, onCancel, onboarding }: Props) {
  const uid = useId();
  const [couple, setCouple] = useState((profile?.diners.length ?? 0) > 1);
  const [diners, setDiners] = useState(() => seedDiners(profile, userName));
  // The name the group sees follows the diners ("Mia and Jo") until someone edits it.
  const [name, setName] = useState(() => profile?.name ?? "");
  const [nameTouched, setNameTouched] = useState(() => !!profile?.name);
  const [color, setColor] = useState<Color>(profile?.color ?? "yolk");
  const [mascot, setMascot] = useState<MascotId>(() => mascotId(profile?.mascot));
  const [payNote, setPayNote] = useState(() => profile?.payNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const active = diners.slice(0, couple ? 2 : 1);
  const derived = householdNames(active.filter((d) => d.name.trim())).slice(0, NAME_MAX);
  const shownName = nameTouched ? name : derived;
  // The pay links in the note as it's typed: Money will offer each as one button (see lib/pay-link).
  const seen = payLinks(payNote).map((l) => l.provider);
  const payRef = useRef<HTMLInputElement>(null);
  // Counts the starts put in the note, so the caret lands after each once it's there.
  const [started, setStarted] = useState(0);
  useEffect(() => {
    const field = payRef.current;
    if (started && field) field.setSelectionRange(field.value.length, field.value.length);
  }, [started]);

  /** A provider's chip: its link is started at the note's end, and the field is ready for the name. */
  function startPay(start: string) {
    setPayNote(withStart(payNote, start));
    setError("");
    payRef.current?.focus();
    setStarted((n) => n + 1);
  }

  function editDiner(index: number, patch: Partial<DraftDiner>) {
    setDiners((list) => list.map((d, i) => (i === index ? { ...d, ...patch } : d)));
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const payload = active.map((d) => ({ ...(d.id ? { id: d.id } : {}), name: d.name.trim(), diet: d.diet.trim() }));
    const household = shownName.trim() || derived;
    if (payload.some((d) => !d.name)) {
      setError(couple ? "Add a name for both of you." : "Add your name.");
      return;
    }
    if (!household) {
      setError("Add the name your group will see.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save({ name: household, color, mascot, payNote: payNote.trim(), diners: payload });
    } catch (err) {
      // The draft stays in state, so nothing typed is lost; show why and allow a retry.
      setError(failure(err, "Couldn’t save your household. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const sizeOption = (two: boolean) => {
    const on = couple === two;
    return (
      <label className={"opt" + (on ? " on" : "") + (hasGroups && !on ? " off" : "")}>
        <input type="radio" name={`${uid}-size`} checked={on} disabled={busy || (hasGroups && !on)} onChange={() => { setCouple(two); setError(""); }} />
        <Household people={two ? 2 : 1} color={color} size={48} />
        <b>{two ? "Two of us" : "Just me"}</b>
      </label>
    );
  };

  return (
    <form className="form" onSubmit={submit} aria-busy={busy}>
      <fieldset className="field">
        <legend className="kicker">who’s eating</legend>
        <div className="opts two-up">
          {sizeOption(false)}
          {sizeOption(true)}
        </div>
      </fieldset>

      {active.map((diner, i) => {
        const id = `${uid}-diner${i}`;
        const who = couple ? (i === 0 ? "first person" : "second person") : "you";
        return (
          <fieldset className="well diner" key={i}>
            <legend className="kicker">{who}</legend>
            <div className="field">
              <label className="sr" htmlFor={`${id}-name`}>{couple ? `Name of the ${who}` : "Your name"}</label>
              <input id={`${id}-name`} className="input" value={diner.name} maxLength={NAME_MAX} required placeholder={i === 0 ? "Your name" : "Their name"}
                disabled={busy} autoComplete={i === 0 ? "given-name" : "off"} onChange={(e) => editDiner(i, { name: e.target.value })} />
            </div>
            <div className="field">
              <label className="tiny" htmlFor={`${id}-diet`}>Food notes</label>
              <input id={`${id}-diet`} className="input" value={diner.diet} maxLength={DIET_MAX}
                placeholder="Vegetarian, no peanuts, nothing too spicy" disabled={busy}
                onChange={(e) => editDiner(i, { diet: e.target.value })} />
            </div>
          </fieldset>
        );
      })}

      <p className="tiny">Food notes are optional. Hosts see them when you ask to join, and members can see them once you’re in.</p>
      {!onboarding && <>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-name`}>name your group sees</label>
          <input id={`${uid}-name`} className="input" value={shownName} maxLength={NAME_MAX} placeholder={derived || "Mia and Jo"}
            disabled={busy} onChange={(e) => { setName(e.target.value); setNameTouched(true); setError(""); }} />
        </div>

        <div className="field">
          <label className="kicker" htmlFor={`${uid}-pay`}>how to pay you (optional)</label>
          <input ref={payRef} id={`${uid}-pay`} className="input" value={payNote} maxLength={PAY_MAX} placeholder="paypal.me/you, or cash is fine"
            disabled={busy} autoComplete="off" onChange={(e) => { setPayNote(e.target.value); setError(""); }} />
          {/* A chip for each provider starts its link for you; once what's typed is a link Money can open, it ticks. */}
          <div className="pay-picks" role="group" aria-label="Pay links">
            {PAY_STARTS.map(({ provider, start }) => (seen.includes(provider) ? (
              <span key={provider} className="chip static sm like pay-pick"><Icon name="check" size={12} stroke={3} />{provider}</span>
            ) : (
              <button key={provider} type="button" className="chip sm pay-pick" disabled={busy || withStart(payNote, start).length > PAY_MAX} onClick={() => startPay(start)}>
                <Icon name="plus" size={12} stroke={3} /><span className="sr">Add</span>{" "}{provider}
              </button>
            )))}
          </div>
          <span className="sr" role="status">{seen.length ? `1-tap ${joinAnd(seen)} ${seen.length === 1 ? "link" : "links"}` : ""}</span>
        </div>

        <fieldset className="field">
          <legend className="kicker">your character</legend>
          <div className="look-preview">
            <Avatar key={mascot} large mascot={mascot} color={color} />
            <b>{shownName.trim() || derived || "Your household"}</b>
            <span className="tiny">{`${MASCOTS[mascot].name}, ${MASCOTS[mascot].kind} · ${COLOR_NAME[color]}`}</span>
          </div>
          <div className="mascot-picker">
            {MASCOT_IDS.map((id) => {
              const m = MASCOTS[id];
              const on = mascot === id;
              return (
                <label key={id} className={"opt mascot-opt" + (on ? " on" : "")}>
                  <input type="radio" name={`${uid}-mascot`} value={id} checked={on} disabled={busy} aria-label={`${m.name}, ${m.kind}`}
                    onChange={() => { setMascot(id); setError(""); }} />
                  <Avatar mascot={id} color={color} />
                  {on ? <span className="mascot-tick" aria-hidden="true"><Icon name="check" size={13} stroke={3.2} /></span> : null}
                  <b>{m.name}</b>
                  <span className="tiny">{m.kind}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="field">
          <legend className="kicker">your colour</legend>
          <div className="swatches">
            {COLORS.map((c) => (
              <label key={c} className={color === c ? "swatch on" : "swatch"} title={COLOR_NAME[c]}
                style={{ "--sw": `var(--${c})`, "--sw-edge": `var(--${c}-edge)` } as CSSProperties}>
                <input type="radio" name={`${uid}-color`} checked={color === c} disabled={busy} onChange={() => setColor(c)} aria-label={COLOR_NAME[c]} />
                {color === c ? <Icon name="check" size={18} stroke={3} /> : null}
              </label>
            ))}
          </div>
        </fieldset>

      </>}
      {error && <p className="err" role="alert">{error}</p>}

      <div className="col" style={{ gap: 10 }}>
        <button type="submit" className="btn primary wide" disabled={busy}>
          {busy ? "Saving…" : profile ? "Save household" : couple ? "That’s us" : "That’s me"}
        </button>
        {onCancel && (
          <button type="button" className="btn ghost wide" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

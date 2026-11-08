"use client";

import { useId, useState, type CSSProperties, type FormEvent } from "react";
import type { Color, MascotId, Profile } from "../lib/types";
import { MASCOTS, MASCOT_IDS, mascotId } from "../lib/mascots";
import { Icon } from "./icons";
import { Avatar, Household } from "./ui";
import { COLORS, COLOR_NAME, failure, householdNames } from "./kit";

type Props = {
  profile: Profile | null;
  hasGroups: boolean;
  userName: string;
  save: (fields: Record<string, unknown>) => Promise<void>;
  onCancel?: () => void;
};

type DraftDiner = { id?: string; name: string; diet: string };

const NAME_MAX = 60;
const DIET_MAX = 500;

// Keep two draft rows at all times so flipping Just me / Two of us never discards typing.
function seedDiners(profile: Profile | null, userName: string): DraftDiner[] {
  const [first, second] = profile?.diners ?? [];
  const seed = userName.includes("@") ? "" : userName.trim().slice(0, NAME_MAX); // never prefill an email address
  return [
    first ? { ...first } : { name: seed, diet: "" },
    second ? { ...second } : { name: "", diet: "" },
  ];
}

export default function ProfileForm({ profile, hasGroups, userName, save, onCancel }: Props) {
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
        <span className="tiny">{two ? "One account books for both, each with their own food notes." : "You book one plate at a time."}</span>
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
        {hasGroups && (
          <span className="tiny">You’re in a group, so this stays as it is. Leave your groups first to switch between just you and two of you.</span>
        )}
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
      <p className="tiny"><Icon name="lock" size={12} stroke={2.4} /> Hosts see names and food notes when you ask to join. Cooks see them for their nights.</p>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-name`}>name your group sees</label>
        <input id={`${uid}-name`} className="input" value={shownName} maxLength={NAME_MAX} placeholder={derived || "Mia and Jo"}
          disabled={busy} onChange={(e) => { setName(e.target.value); setNameTouched(true); setError(""); }} />
      </div>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-pay`}>how to pay you (optional)</label>
        <input id={`${uid}-pay`} className="input" value={payNote} maxLength={120} placeholder="monzo.me/you, PayPal, bank transfer, cash is fine"
          disabled={busy} autoComplete="off" onChange={(e) => { setPayNote(e.target.value); setError(""); }} aria-describedby={`${uid}-pay-hint`} />
        <span className="tiny" id={`${uid}-pay-hint`}>Shown only to people in your groups, in Money beside what they owe you. chow never moves money.</span>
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
        <span className="tiny">Everyone in your groups sees your character beside your name.</span>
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
        <span className="tiny">Colours your buttons and sits behind your character for everyone.</span>
      </fieldset>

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

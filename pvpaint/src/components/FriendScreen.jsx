import { useState } from "react";
import { ArrowLeft, Clipboard, Check, ShieldCheck, Users } from "lucide-react";
import { Tape } from "./studio.jsx";

export default function FriendScreen({ room, onCancel }) {
  const [copied, setCopied] = useState(false);
  const host = room?.role === "host";
  const critic = room?.role === "critic";
  const drawing = room?.status === "drawing";
  const connecting = room?.status === "connecting";

  async function copyCode() {
    if (!room?.code) return;
    await navigator.clipboard?.writeText(room.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const title = connecting
    ? "Opening the paintbox…"
    : drawing
      ? "Brushes are flying!"
      : host
        ? "Your friendly table is ready"
        : "You’re on the friend jury";
  const copy = connecting
    ? "Checking that code and finding your seat."
    : drawing
      ? "The two artists are painting blind. Stay here—the canvases will appear when both brushes are down."
      : host
        ? "Send this code to one painter. Up to three more friends can use the same code to join the jury."
        : "Waiting for the host’s opponent. The paintings will arrive here as soon as their duel is finished.";

  return (
    <main className="queue-stage friend-stage">
      <section className="card queue-card friend-room-card">
        <Tape pos="c" tone="mint" />
        <span className="friend-off"><ShieldCheck size={15} /> friendly game · MMR off</span>
        <div className="friend-people" aria-hidden>
          <span>☺</span><i>✦</i><span>☺</span>
        </div>
        <span className="eyebrow">private studio table</span>
        <h1>{title}</h1>
        <p>{copy}</p>

        {room?.code && (
          <button className="friend-code" onClick={copyCode} aria-label={`Copy friend code ${room.code}`}>
            <span>{room.code}</span>
            {copied ? <Check size={18} /> : <Clipboard size={18} />}
          </button>
        )}

        {!connecting && (
          <div className="friend-jury-count">
            <Users size={17} />
            <strong>{room?.criticCount ?? 0}/{room?.criticSlots ?? 3}</strong>
            invited judges ready
          </div>
        )}

        <div>
          <button className="btn btn-ghost" onClick={onCancel}>
            <ArrowLeft size={17} /> {critic ? "Leave jury" : "Close friend room"}
          </button>
        </div>
      </section>
    </main>
  );
}

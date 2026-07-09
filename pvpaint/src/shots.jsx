/* Dev-only fixture page for design review: renders every screen with mock
   data at /shots.html. Not referenced by the app build. */
import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

// Mock the REST layer before screen modules import it.
const rank = (key, label, short, minMmr, progress = 50) => ({
  key, label, short, minMmr, progress, nextLabel: "Silver I", nextMmr: 1600,
});
const SILVER_2 = rank("silver-2", "Silver II", "S2", 1400, 58);
const SILVER_3 = rank("silver-3", "Silver III", "S3", 1200, 66);
const FIXTURES = {
  "/api/leaderboards": {
    drawers: [
      { username: "mona", mmr: 1516, rank: SILVER_2, matches: 12, wins: 9 },
      { username: "brushjr", mmr: 1468, rank: SILVER_2, matches: 10, wins: 6 },
      { username: "turpentina", mmr: 1372, rank: SILVER_3, matches: 8, wins: 5 },
      { username: "gesso_kid", mmr: 1284, rank: SILVER_3, matches: 5, wins: 2 },
    ],
    critics: [
      { username: "eagle_eye", mmr: 1556, rank: SILVER_2, matches: 14 },
      { username: "turpentina", mmr: 1433, rank: SILVER_2, matches: 9 },
      { username: "half_point", mmr: 1318, rank: SILVER_3, matches: 7 },
    ],
  },
  "/api/recent": {
    matches: [
      { id: "m1", prompt: "a crab DJ at sunrise", a: { username: "mona" }, b: { username: "brushjr" }, scoreA: 7.33, scoreB: 5.5, winner: "A" },
      { id: "m2", prompt: "the last slice of pizza", a: { username: "gesso_kid" }, b: { username: "turpentina" }, scoreA: 4, scoreB: 4, winner: "tie" },
      { id: "m3", prompt: "a lighthouse with legs", a: { username: "brushjr" }, b: { username: "mona" }, scoreA: null, scoreB: null, winner: "unrated" },
    ],
  },
};
const realFetch = window.fetch.bind(window);
window.fetch = (url, opts) => {
  const path = typeof url === "string" ? url : url.url;
  if (FIXTURES[path]) {
    return Promise.resolve(new Response(JSON.stringify(FIXTURES[path]), { status: 200 }));
  }
  return realFetch(url, opts);
};

const { default: AuthScreen } = await import("./components/AuthScreen.jsx");
const { default: Lobby } = await import("./components/Lobby.jsx");
const { default: QueueScreen } = await import("./components/QueueScreen.jsx");
const { default: FriendScreen } = await import("./components/FriendScreen.jsx");
const { default: DrawingCanvas } = await import("./components/DrawingCanvas.jsx");
const { default: RatingPanel } = await import("./components/RatingPanel.jsx");
const { default: ResultsScreen } = await import("./components/ResultsScreen.jsx");
const { Pour } = await import("./components/studio.jsx");

// Paint a fake submission so frames have something hanging in them.
function fakeDrawing(seedHue) {
  const c = document.createElement("canvas");
  c.width = c.height = 560;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 560, 560);
  x.lineCap = "round";
  const cols = [`hsl(${seedHue} 70% 45%)`, `hsl(${seedHue + 40} 80% 55%)`, "#1c1c1c"];
  for (let i = 0; i < 14; i++) {
    x.strokeStyle = cols[i % 3];
    x.lineWidth = 6 + (i % 5) * 4;
    x.beginPath();
    const px = 60 + ((i * 97) % 420), py = 60 + ((i * 151) % 420);
    x.moveTo(px, py);
    x.quadraticCurveTo(px + 120, py - 60, px + ((i * 53) % 180), py + 100);
    x.stroke();
  }
  x.fillStyle = cols[seedHue % 3 === 0 ? 0 : 1];
  x.beginPath();
  x.arc(280, 280, 70, 0, Math.PI * 2);
  x.fill();
  return c.toDataURL("image/png");
}

const user = {
  id: "u1", username: "mona",
  drawerMmr: 1516, criticMmr: 1396,
  drawerRank: SILVER_2, criticRank: SILVER_3,
};
const in3min = Date.now() + 3 * 60 * 1000;
const imgA = fakeDrawing(10);
const imgB = fakeDrawing(200);

const reveal = {
  matchId: "m9", role: "critic", side: undefined, prompt: "a crab DJ at sunrise",
  mode: "ranked", ranked: true,
  images: { A: imgA, B: imgB }, ratingEndsAt: Date.now() + 90_000, alreadyRated: false,
};
const results = {
  matchId: "m9", prompt: "a crab DJ at sunrise", winner: "A", scoreA: 7.33, scoreB: 5.5,
  mode: "ranked", ranked: true,
  a: { username: "mona", mmrDelta: 14, mmrBefore: 1502, mmrAfter: 1516, rankBefore: SILVER_2, rankAfter: SILVER_2 },
  b: { username: "brushjr", mmrDelta: -14, mmrBefore: 1482, mmrAfter: 1468, rankBefore: SILVER_2, rankAfter: SILVER_2 },
  images: { A: imgA, B: imgB },
  you: { role: "drawer", side: "A" },
  critics: [
    { userId: "c1", username: "eagle_eye", scoreA: 7.5, scoreB: 5.5, err: 0.17, correctPick: true, mmrDelta: 15, mmrAfter: 1556, rankBefore: SILVER_2, rankAfter: SILVER_2, commentA: "great linework on the claws" },
    { userId: "c2", username: "half_point", scoreA: 7, scoreB: 5, err: 0.42, correctPick: true, mmrDelta: 15, mmrAfter: 1318, rankBefore: SILVER_3, rankAfter: SILVER_3, commentB: "sunrise reads as a fried egg" },
    { userId: "c3", username: "turpentina", scoreA: 7.5, scoreB: 6, err: 0.33, correctPick: true, mmrDelta: 15, mmrAfter: 1433, rankBefore: SILVER_2, rankAfter: SILVER_2 },
  ],
};

function Section({ id, label, children }) {
  return (
    <section id={id} data-shot={id} className="min-h-screen p-4 sm:p-6 pt-12 border-b-2 border-dashed border-[#2e2344]/20">
      <div className="max-w-5xl mx-auto mb-4">
        <span className="swatch">{label}</span>
      </div>
      {children}
    </section>
  );
}

function Shots() {
  const only = new URLSearchParams(window.location.search).get("screen");
  const show = (id) => !only || only === id;
  return (
    <>
      <Pour />
      {show("auth") && <Section id="auth" label="1 · auth"><AuthScreen onAuth={() => {}} /></Section>}
      {show("lobby") && <Section id="lobby" label="2 · lobby"><Lobby user={user} onQueue={() => {}} onLogout={() => {}} onFriendCreate={() => {}} onFriendJoin={() => {}} onFriendJudge={() => {}} /></Section>}
      {show("queue") && <Section id="queue" label="3 · queue"><QueueScreen role="drawer" size={3} user={user} onCancel={() => {}} /></Section>}
      {show("friend") && <Section id="friend" label="3b · friend room"><FriendScreen room={{ code: "ART234", role: "host", status: "waiting", criticCount: 2, criticSlots: 3 }} onCancel={() => {}} /></Section>}
      {show("draw") && <Section id="draw" label="4 · drawing">
        <DrawingCanvas
          prompt="a crab DJ at sunrise" endsAt={in3min}
          mode="ranked" opponent={{ username: "brushjr", drawerMmr: 1468, rank: SILVER_2 }}
          oppStrokes={14} oppSubmitted={false} submitted={false}
          onSubmit={() => {}} onActivity={() => {}}
        />
      </Section>}
      {show("rate") && <Section id="rate" label="5 · rating (critic)">
        <RatingPanel reveal={reveal} progress={{ count: 1, needed: 3, ratingEndsAt: reveal.ratingEndsAt }} onRate={() => {}} />
      </Section>}
      {show("results") && <Section id="results" label="6 · results">
        <ResultsScreen results={results} user={{ ...user, id: "someone-else" }} onQueueAgain={() => {}} onFriendAgain={() => {}} onLobby={() => {}} />
      </Section>}
    </>
  );
}

createRoot(document.getElementById("root")).render(<Shots />);

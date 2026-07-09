import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "./lib/api.js";
import { connectWS } from "./lib/ws.js";
import { Pour, PaintBlob, Splat } from "./components/studio.jsx";
import AuthScreen from "./components/AuthScreen.jsx";
import Lobby from "./components/Lobby.jsx";
import QueueScreen from "./components/QueueScreen.jsx";
import DrawingCanvas from "./components/DrawingCanvas.jsx";
import RatingPanel from "./components/RatingPanel.jsx";
import ResultsScreen from "./components/ResultsScreen.jsx";

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState("lobby");
  const [queueRole, setQueueRole] = useState(null);
  const [queueSize, setQueueSize] = useState(1);
  const [match, setMatch] = useState(null);
  const [oppStrokes, setOppStrokes] = useState(0);
  const [oppSubmitted, setOppSubmitted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [reveal, setReveal] = useState(null);
  const [progress, setProgress] = useState({ count: 0, needed: 3, ratingEndsAt: null });
  const [results, setResults] = useState(null);
  const [toast, setToast] = useState(null);
  const [conn, setConn] = useState("idle");
  const wsRef = useRef(null);

  const showToast = useCallback((message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const handleMessage = useCallback((msg) => {
    switch (msg.type) {
      case "identified": setUser(msg.user); break;
      case "queue:status": setQueueSize(msg.size); break;
      case "match:start":
        setMatch(msg);
        setSubmitted(false); setOppStrokes(0); setOppSubmitted(false);
        setScreen("drawing");
        break;
      case "opponent:activity": setOppStrokes(msg.strokes); break;
      case "opponent:submitted": setOppSubmitted(true); break;
      case "reveal":
        setReveal(msg);
        setProgress({ count: 0, needed: 3, ratingEndsAt: msg.ratingEndsAt });
        setScreen("rating");
        break;
      case "rating:progress":
        setProgress({ count: msg.count, needed: msg.needed, ratingEndsAt: msg.ratingEndsAt });
        break;
      case "results": setResults(msg); setScreen("results"); break;
      case "match:aborted": showToast(msg.reason); setScreen("lobby"); break;
      case "error": showToast(msg.message); break;
      default: break;
    }
  }, [showToast]);
  const handleRef = useRef(handleMessage);
  useEffect(() => { handleRef.current = handleMessage; }, [handleMessage]);

  const connect = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = connectWS({
      token: getToken(),
      onMessage: (m) => handleRef.current(m),
      onStatus: setConn,
    });
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setBooting(false);
      return;
    }
    api("me")
      .then(({ user: u }) => { setUser(u); connect(); })
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
    return () => wsRef.current?.close();
  }, [connect]);

  const send = (msg) => wsRef.current?.send(msg);

  function onAuth(u) { setUser(u); setScreen("lobby"); connect(); }
  function logout() {
    wsRef.current?.close();
    setToken(null);
    setUser(null);
    setScreen("lobby");
  }
  function queueAs(role) {
    setQueueRole(role); setQueueSize(1); setScreen("queue");
    send({ type: "queue:join", role });
  }
  function cancelQueue() { send({ type: "queue:leave" }); setScreen("lobby"); }
  function submitDrawing(imageDataUrl) { setSubmitted(true); send({ type: "draw:submit", imageDataUrl }); }
  function sendActivity(strokes) { send({ type: "activity", strokes }); }
  function submitRating(payload) { send({ type: "rate", ...payload }); }
  async function refreshUser() {
    try {
      const { user: u } = await api("me");
      setUser(u);
    } catch {
      /* keep old */
    }
  }
  function backToLobby() { refreshUser(); setScreen("lobby"); }

  if (booting) {
    return (
      <>
        <Pour />
        <div className="min-h-screen grid place-items-center">
          <div className="flex items-center gap-3">
            <PaintBlob size={32} color="#ff6b9d" />
            <span className="swatch">opening the studio… 🎨</span>
            <Splat size={22} color="#ffd93d" />
          </div>
        </div>
      </>
    );
  }
  if (!user) {
    return (
      <>
        <Pour />
        <AuthScreen onAuth={onAuth} />
      </>
    );
  }

  return (
    <div className="min-h-screen p-4 sm:p-6 pt-9 sm:pt-10 pb-14">
      <Pour />
      {toast && <div role="alert" className="toast">{toast}</div>}
      {conn === "reconnecting" && <div className="fixed bottom-4 right-4 z-50 swatch">reconnecting…</div>}

      {screen === "lobby" && <Lobby user={user} onQueue={queueAs} onLogout={logout} />}
      {screen === "queue" && <QueueScreen role={queueRole} size={queueSize} onCancel={cancelQueue} />}
      {screen === "drawing" && match && (
        <DrawingCanvas
          key={match.matchId}
          prompt={match.prompt} endsAt={match.endsAt} opponent={match.opponent}
          oppStrokes={oppStrokes} oppSubmitted={oppSubmitted} submitted={submitted}
          onSubmit={submitDrawing} onActivity={sendActivity}
        />
      )}
      {screen === "rating" && reveal && (
        <RatingPanel key={reveal.matchId} reveal={reveal} progress={progress} onRate={submitRating} />
      )}
      {screen === "results" && results && (
        <ResultsScreen
          results={results} user={user}
          onQueueAgain={(role) => { refreshUser(); queueAs(role); }}
          onLobby={backToLobby}
        />
      )}
    </div>
  );
}

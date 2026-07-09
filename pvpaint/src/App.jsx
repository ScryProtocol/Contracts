import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "./lib/api.js";
import { connectWS } from "./lib/ws.js";
import { Pour } from "./components/studio.jsx";
import AuthScreen from "./components/AuthScreen.jsx";
import Lobby from "./components/Lobby.jsx";
import QueueScreen from "./components/QueueScreen.jsx";
import FriendScreen from "./components/FriendScreen.jsx";
import DrawingCanvas from "./components/DrawingCanvas.jsx";
import RatingPanel from "./components/RatingPanel.jsx";
import ResultsScreen from "./components/ResultsScreen.jsx";

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState("lobby");
  const [queueRole, setQueueRole] = useState(null);
  const [queueSize, setQueueSize] = useState(1);
  const [friendRoom, setFriendRoom] = useState(null);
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
      case "friend:status":
        setFriendRoom(msg);
        setScreen("friend");
        break;
      case "friend:error":
        showToast(msg.message);
        setFriendRoom(null);
        setScreen("lobby");
        break;
      case "friend:cancelled":
        if (!msg.message.startsWith("You left")) showToast(msg.message);
        setFriendRoom(null);
        setScreen("lobby");
        break;
      case "match:start":
        setMatch(msg);
        setFriendRoom(null);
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
      case "match:aborted": showToast(msg.reason); setFriendRoom(null); setScreen("lobby"); break;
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
  function friendAction(action, code = null) {
    const role = action === "friend:create" ? "host" : action === "friend:judge" ? "critic" : "guest";
    setFriendRoom({ code, role, status: "connecting", criticCount: 0, criticSlots: 3 });
    setScreen("friend");
    send({ type: action, ...(code ? { code } : {}) });
  }
  function cancelFriend() {
    send({ type: "friend:leave" });
    setFriendRoom(null);
    setScreen("lobby");
  }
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
          <div className="queue-count"><strong>●</strong> unlocking the studio</div>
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
    <div className="site-shell">
      <Pour />
      {toast && <div role="alert" className="toast">{toast}</div>}
      {conn === "reconnecting" && <div className="fixed bottom-4 right-4 z-50 swatch">studio signal reconnecting…</div>}

      {screen === "lobby" && (
        <Lobby
          user={user} onQueue={queueAs} onLogout={logout}
          onFriendCreate={() => friendAction("friend:create")}
          onFriendJoin={(code) => friendAction("friend:join", code)}
          onFriendJudge={(code) => friendAction("friend:judge", code)}
        />
      )}
      {screen === "queue" && <QueueScreen role={queueRole} size={queueSize} user={user} onCancel={cancelQueue} />}
      {screen === "friend" && <FriendScreen room={friendRoom} onCancel={cancelFriend} />}
      {screen === "drawing" && match && (
        <DrawingCanvas
          key={match.matchId}
          prompt={match.prompt} endsAt={match.endsAt} opponent={match.opponent}
          mode={match.mode} friendCode={match.friendCode}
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
          onFriendAgain={() => friendAction("friend:create")}
          onLobby={backToLobby}
        />
      )}
    </div>
  );
}

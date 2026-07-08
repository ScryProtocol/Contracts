export function connectWS({ token, onMessage, onStatus }) {
  let ws = null;
  let closed = false;
  let attempts = 0;

  function open() {
    if (closed) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      attempts = 0;
      onStatus?.("connected");
      ws.send(JSON.stringify({ type: "identify", token }));
    };
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(e.data));
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (closed) return;
      onStatus?.("reconnecting");
      setTimeout(open, Math.min(5000, 500 * 2 ** attempts++));
    };
  }

  open();
  return {
    send: (msg) => {
      if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
    },
    close: () => {
      closed = true;
      ws?.close();
    },
  };
}

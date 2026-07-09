import React from "react";
import ReactDOM from "react-dom/client";
import Flip from "./flip.jsx";
import "./styles.css";

// The shipped product is the Shard basket-pool app (flip.jsx).
// The older PayETHDAO sale UI lives in App.jsx and is intentionally NOT
// mounted here — importing/rendering both stacked two full-page apps (two
// headers, two wallet flows, two chain-switchers) onto one URL. To ship the
// PAY sale instead, render <App /> from "./App.jsx"; to ship both, add routing.
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Flip />
  </React.StrictMode>,
);

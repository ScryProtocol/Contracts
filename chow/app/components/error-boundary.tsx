"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Mascot, accentVars, worldVars } from "./ui";

type State = { failed: boolean };

/**
 * Around the whole client tree: a render error anywhere used to blank the screen with nothing to tap. Now it shows
 * Simmer and a Reload button, and logs what broke. Nothing saved is lost: the server has it, and a reload shows it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Chow screen failed", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div id="chow-root" style={{ height: "100dvh" }}>
        <div className="stage">
          <div className="phone" style={{ ...worldVars("yolk"), ...accentVars("yolk") }}>
            <main className="scr noTab">
              <section className="hello">
                <Mascot size={104} />
                <h1 className="h1">Something went wrong</h1>
                <p className="sub" role="alert">This screen hit a snag. Your groups and everything saved are safe; reloading brings them back.</p>
                <button type="button" className="btn soft" onClick={() => window.location.reload()}>Reload</button>
              </section>
            </main>
          </div>
        </div>
      </div>
    );
  }
}

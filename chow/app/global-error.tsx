"use client";

// The last resort, when the layout itself can't render: no stylesheet is guaranteed here, so the styles are inline.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#EEF2F5", color: "#45362F", fontFamily: '"Zen Maru Gothic", "Segoe UI", system-ui, sans-serif', textAlign: "center" }}>
        <main style={{ maxWidth: "34ch", padding: 24 }}>
          <h1 style={{ fontSize: 26, lineHeight: 1.25 }}>chow couldn’t draw this page</h1>
          <p style={{ fontSize: 15, lineHeight: 1.55 }}>Nothing saved is lost. Trying again usually fixes it.</p>
          <button type="button" onClick={() => reset()} style={{ border: "none", borderRadius: 999, padding: "14px 22px", background: "#F2D58E", color: "#45362F", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

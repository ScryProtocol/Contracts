// iOS-style device frame that wraps the whole app. Clamped to 390×844 (iPhone
// 14 Pro logical size) but shrinks to fit narrow viewports.

export function PhoneFrame({ children }) {
  return (
    <div style={{
      width: 390, maxWidth: 'calc(100vw - 24px)', height: 'min(844px, calc(100vh - 48px))',
      background: '#000', borderRadius: 50, padding: 10,
      boxShadow: '0 30px 60px rgba(0,0,0,0.25), 0 0 0 2px #222 inset',
      position: 'relative',
    }}>
      <div style={{
        width: '100%', height: '100%', borderRadius: 42, overflow: 'hidden',
        background: '#FFF6EC', position: 'relative',
      }}>
        {/* dynamic island */}
        <div style={{
          position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
          width: 120, height: 28, background: '#000', borderRadius: 14, zIndex: 50,
        }}/>
        {children}
      </div>
    </div>
  );
}

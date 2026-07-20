# Spot Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a modern Vite + React Spot suite hub (Spot + Stream + Sub) with aurora/glass UI, wired to existing contracts on Ethereum, Optimism, and Base.

**Architecture:** New SPA at `spot-suite/` with shared shell (nav, wallet, aurora theme), per-product pages, thin viem/wagmi hooks over existing Spot/Stream ABIs, and token lists ported from ScryProtocol/dApp spotlol.

**Tech Stack:** Vite, React 18, TypeScript, Tailwind CSS, wagmi v2, viem, RainbowKit, react-router-dom, react-hot-toast, Vitest (unit tests for pure utils).

## Global Constraints

- Location: `spot-suite/` only — do not modify legacy ScryProtocol dApp files.
- No MUI; Tailwind + CSS variables only.
- Chains: `1` (Ethereum), `10` (Optimism), `8453` (Base).
- Keep existing contracts; no Solidity changes.
- Soft aurora / glass visual system per design spec.
- Spot first, then Stream, then Sub.
- `npm run build` must succeed.
- No secrets; public RPCs + optional `VITE_*` env overrides.

**Spec:** `docs/superpowers/specs/2026-07-20-spot-suite-design.md`

---

## File map

| Path | Responsibility |
|------|----------------|
| `spot-suite/package.json` | Dependencies and scripts |
| `spot-suite/vite.config.ts` | Vite + React + path alias |
| `spot-suite/tsconfig.json` | TypeScript |
| `spot-suite/tailwind.config.js` | Tailwind content paths |
| `spot-suite/postcss.config.js` | PostCSS |
| `spot-suite/index.html` | Entry HTML |
| `spot-suite/src/main.tsx` | React root |
| `spot-suite/src/App.tsx` | Router routes |
| `spot-suite/src/styles/globals.css` | Aurora tokens, glass, motion |
| `spot-suite/src/app/providers.tsx` | Wagmi + RainbowKit + Query + Toaster |
| `spot-suite/src/app/layout.tsx` | Shell: bg, top nav, mobile nav |
| `spot-suite/src/lib/chains.ts` | Supported chains + wagmi chain objects |
| `spot-suite/src/lib/contracts/addresses.ts` | Per-chain Spot/Stream addresses |
| `spot-suite/src/lib/contracts/abis.ts` | Minimal ABIs |
| `spot-suite/src/lib/tokens/lists.ts` | Token lists chainId → tokens |
| `spot-suite/src/lib/format.ts` | shortAddress, formatAmount, parseAmount helpers |
| `spot-suite/src/lib/errors.ts` | Humanize wallet/contract errors |
| `spot-suite/src/lib/hooks/useErc20.ts` | decimals, allowance, approve |
| `spot-suite/src/lib/hooks/useResolveAddress.ts` | ENS → address |
| `spot-suite/src/lib/hooks/useSpot.ts` | Spot reads/writes |
| `spot-suite/src/lib/hooks/useStream.ts` | Stream reads/writes |
| `spot-suite/src/lib/hooks/useSub.ts` | Sub fronts + stream actions |
| `spot-suite/src/components/ui/*` | GlassCard, AuroraBg, Button, Field, EmptyState, Skeleton, Tabs |
| `spot-suite/src/components/wallet/*` | WrongChainBanner |
| `spot-suite/src/components/spot/*` | AllowForm, PositionCard, SpotBook |
| `spot-suite/src/components/stream/*` | StreamForm, StreamCard |
| `spot-suite/src/components/sub/*` | FrontList, SubscribePanel |
| `spot-suite/src/pages/SpotPage.tsx` | Spot screen |
| `spot-suite/src/pages/StreamPage.tsx` | Stream screen |
| `spot-suite/src/pages/SubPage.tsx` | Sub screen |
| `spot-suite/src/lib/format.test.ts` | Unit tests for format helpers |
| `spot-suite/public/favicon.svg` | Gradient mark |

---

### Task 1: Scaffold project + theme shell

**Files:**
- Create: all scaffold files listed above under `spot-suite/` except product hooks/pages content (stubs OK)
- Test: `cd spot-suite && npm install && npm run build`

**Interfaces:**
- Produces: runnable Vite app with routes `/`, `/stream`, `/sub` rendering placeholder pages inside aurora shell

- [ ] **Step 1: Create package.json and config**

```json
{
  "name": "spot-suite",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "test": "vitest run"
  },
  "dependencies": {
    "@rainbow-me/rainbowkit": "^2.2.0",
    "@tanstack/react-query": "^5.60.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-hot-toast": "^2.4.1",
    "react-router-dom": "^6.28.0",
    "viem": "^2.21.0",
    "wagmi": "^2.12.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.15",
    "typescript": "^5.6.3",
    "vite": "^5.4.11",
    "vitest": "^2.1.5"
  }
}
```

Use WalletConnect project id from `import.meta.env.VITE_WC_PROJECT_ID` or a documented demo placeholder.

- [ ] **Step 2: Add globals.css aurora tokens**

```css
:root {
  --bg-0: #0b1020;
  --bg-1: #1a1440;
  --glass: rgba(255, 255, 255, 0.08);
  --glass-border: rgba(255, 255, 255, 0.12);
  --text: #f8fafc;
  --text-muted: #94a3b8;
  --mint: #5eead4;
  --lilac: #c4b5fd;
  --accent: linear-gradient(135deg, #5eead4 0%, #c4b5fd 100%);
}
body {
  margin: 0;
  min-height: 100vh;
  color: var(--text);
  background: radial-gradient(1200px 600px at 20% -10%, #2a1f5c 0%, transparent 55%),
    radial-gradient(900px 500px at 90% 10%, #1e3a5f 0%, transparent 50%),
    linear-gradient(165deg, var(--bg-0), var(--bg-1));
  font-family: Inter, system-ui, sans-serif;
}
.glass {
  background: var(--glass);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(16px);
  border-radius: 1rem;
}
.aurora-blob {
  position: fixed;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.35;
  pointer-events: none;
  z-index: 0;
}
```

- [ ] **Step 3: Wire providers, layout nav, router**

- `providers.tsx`: `getDefaultConfig` with mainnet, optimism, base; `RainbowKitProvider` dark theme; `WagmiProvider`; `QueryClientProvider`; `Toaster`.
- `layout.tsx`: logo “Spot”, nav links Spot/Stream/Sub, `<ConnectButton />`, `<Outlet />`, mobile bottom nav.
- `App.tsx`: routes `SpotPage` `/`, `StreamPage` `/stream`, `SubPage` `/sub`.

- [ ] **Step 4: Install and build**

```bash
cd spot-suite && npm install && npm run build
```

Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add spot-suite docs/superpowers/plans/2026-07-20-spot-suite.md
git commit -m "feat(spot-suite): scaffold Vite app with aurora shell"
```

---

### Task 2: Contracts config, tokens, format utils + tests

**Files:**
- Create: `src/lib/chains.ts`, `src/lib/contracts/addresses.ts`, `src/lib/contracts/abis.ts`, `src/lib/tokens/lists.ts`, `src/lib/format.ts`, `src/lib/errors.ts`, `src/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `SUPPORTED_CHAIN_IDS = [1, 10, 8453] as const`
  - `getSpotAddress(chainId: number): Address | undefined`
  - `getStreamAddress(chainId: number): Address | undefined`
  - `getTokens(chainId: number): TokenInfo[]`
  - `shortAddress(addr: string): string`
  - `formatUnitsDisplay(value: bigint, decimals: number, maxFrac?: number): string`
  - `humanizeError(err: unknown): string`

**Default addresses (from spotlol; same on all chains until overrides known):**

```ts
// addresses.ts
export const SPOT_ADDRESS = {
  1: '0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d',
  10: '0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d',
  8453: '0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d',
} as const;

export const STREAM_ADDRESS = {
  1: '0x27d632e1525a965dadd960a80c40fe8b31f8ea47',
  10: '0x27d632e1525a965dadd960a80c40fe8b31f8ea47',
  8453: '0x27d632e1525a965dadd960a80c40fe8b31f8ea47',
} as const;

// Sub uses a distinct stream deployment in legacy app:
export const SUB_STREAM_ADDRESS = {
  1: '0x2726ef320b8ba1dd043dbacfe5beb088806ef478',
  10: '0x2726ef320b8ba1dd043dbacfe5beb088806ef478',
  8453: '0x2726ef320b8ba1dd043dbacfe5beb088806ef478',
} as const;
```

**Spot ABI (human-readable viem):**

```ts
export const spotAbi = [
  'function allowBorrow(address token, address friend, uint256 amount, uint256 interestRate)',
  'function borrow(address token, address lender, uint256 amount)',
  'function repay(address token, address lender, uint256 amount)',
  'function getSpotInfo(bytes32[] hashes) view returns ((address lender, address friend, address token, uint256 totalBorrowed, uint256 outstanding, uint256 allowable, uint256 interestRate, uint256 lastAccrualTimestamp, uint256 interestAccrued)[] details, uint256[] updatedInterest, uint256[] updatedTotalOwed, uint256[] decimalsArr, string[] names, string[] symbols)',
  'function viewLenderAllowances(address lender) view returns (bytes32[])',
  'function viewFriendAllowances(address friend) view returns (bytes32[])',
] as const;
```

Also export full Stream ABI fragment from legacy Stream.js (allowStream, stream, cancel via allow 0, getStreamDetails, viewStreamerAllowances, viewRecipientAllowances, batchStreamAvailableAllowances, getAvailable).

- [ ] **Step 1: Write format.test.ts**

```ts
import { describe, it, expect } from 'vitest';
import { shortAddress, formatUnitsDisplay } from './format';

describe('shortAddress', () => {
  it('shortens 0x addresses', () => {
    expect(shortAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234…5678');
  });
});

describe('formatUnitsDisplay', () => {
  it('formats with decimals', () => {
    expect(formatUnitsDisplay(1500000n, 6, 2)).toBe('1.5');
  });
});
```

- [ ] **Step 2: Implement format + lists + abis + addresses**

Port token lists exactly for chain IDs 1, 10, 8453 from spotlol `tokens.js`.

- [ ] **Step 3: Run tests**

```bash
cd spot-suite && npm test
```

Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add spot-suite/src/lib
git commit -m "feat(spot-suite): contracts config, tokens, format utils"
```

---

### Task 3: UI primitives + wallet banner

**Files:**
- Create: `src/components/ui/GlassCard.tsx`, `Button.tsx`, `Field.tsx`, `EmptyState.tsx`, `Skeleton.tsx`, `Tabs.tsx`, `AmountChips.tsx`, `src/components/wallet/WrongChainBanner.tsx`

**Interfaces:**
- `GlassCard({ children, className? })`
- `Button({ variant: 'primary' | 'ghost' | 'danger', loading?, ...buttonProps })`
- `Field` label + input/select wrapper
- `Tabs({ tabs, value, onChange })`
- `AmountChips({ onSelect: (pct: number | 'max') => void })`
- `WrongChainBanner` — if `chainId` not in supported, show switch buttons for Base/OP/ETH

- [ ] **Step 1: Implement components with glass styles**
- [ ] **Step 2: Drop WrongChainBanner into layout**
- [ ] **Step 3: Build**

```bash
cd spot-suite && npm run build
```

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(spot-suite): glass UI primitives and wrong-chain banner"
```

---

### Task 4: Spot hooks + full Spot page

**Files:**
- Create: `src/lib/hooks/useErc20.ts`, `useResolveAddress.ts`, `useSpot.ts`
- Create: `src/components/spot/AllowForm.tsx`, `PositionCard.tsx`, `SpotBook.tsx`
- Modify: `src/pages/SpotPage.tsx`

**Interfaces:**
- `useSpotPositions()` → `{ lending: SpotPosition[], borrowing: SpotPosition[], isLoading, refetch }`
- `useSpotActions()` → `{ allowBorrow, borrow, repay, isPending }`
- `SpotPosition`: `{ hash, lender, friend, token, symbol, decimals, allowable, outstanding, totalBorrowed, interestRate, available }`

**Logic (match legacy Spot.js):**

1. `viewLenderAllowances(user)` + `viewFriendAllowances(user)` → hashes
2. `getSpotInfo(hashes)` → map positions
3. `allowBorrow`: resolve ENS friend → ensure ERC20 approve of Spot for amount → `allowBorrow(token, friend, amount, interestRate)` where interestRate is integer (50 = 5.0%)
4. `borrow(token, lender, amount)`
5. `repay`: approve Spot → `repay(token, lender, amount)`

**UI:**
- Hero: “Spot a Friend” + subtitle
- Left: AllowForm
- Right: Tabs Lending | Borrowing with PositionCards
- Empty states when disconnected / no positions
- Share link copy: `?spot=1&token=&friend=&amount=&interest=` prefill form from URL

- [ ] **Step 1: Implement hooks**
- [ ] **Step 2: Implement AllowForm + PositionCard + SpotBook**
- [ ] **Step 3: Wire SpotPage two-column layout**
- [ ] **Step 4: Build**

```bash
cd spot-suite && npm run build
```

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(spot-suite): Spot allow/borrow/repay with positions"
```

---

### Task 5: Stream page

**Files:**
- Create: `src/lib/hooks/useStream.ts`, `src/components/stream/StreamForm.tsx`, `StreamCard.tsx`
- Modify: `src/pages/StreamPage.tsx`

**Interfaces:**
- `useStreamPositions()` → outgoing + incoming with `claimable` (prefer `getAvailable` or getStreamDetails)
- `useStreamActions()` → `allowStream`, `claim` / `batchClaim`, `cancelStream` (allow 0)

**UI:**
- Form: token, recipient, amount, window (seconds or presets 1h/1d/1w), once toggle
- Lists: Outgoing / Incoming tabs
- Incoming cards: claimable live-ish refresh every 5s, Claim button

- [ ] **Step 1: Implement useStream + UI**
- [ ] **Step 2: Build + commit**

```bash
git commit -am "feat(spot-suite): Stream allow, claim, cancel"
```

---

### Task 6: Sub page

**Files:**
- Create: `src/lib/hooks/useSub.ts`, `src/components/sub/FrontList.tsx`, `SubscribePanel.tsx`
- Modify: `src/pages/SubPage.tsx`

**Logic:**
- Fronts stored in `localStorage` key `spot-suite:fronts` as `{ address, name, planPresets[] }[]`
- Subscribe uses `SUB_STREAM_ADDRESS` + `allowStream`
- Owner claim: `batchStreamAvailableAllowances` for recipient hashes
- Share: `?front=0x...` opens SubscribePanel

- [ ] **Step 1: Implement useSub + UI**
- [ ] **Step 2: Build + commit**

```bash
git commit -am "feat(spot-suite): Sub fronts, subscribe, claim"
```

---

### Task 7: Polish + README

**Files:**
- Modify: layout mobile nav polish, skeletons on loading, empty states, `spot-suite/README.md`

**Checks:**
- Loading skeletons on Spot book
- Mobile bottom nav works
- Disconnect / wrong chain UX clear
- README: `npm install`, `npm run dev`, env `VITE_WC_PROJECT_ID`, chains, contract addresses

- [ ] **Step 1: Polish UI**
- [ ] **Step 2: Final build + test**

```bash
cd spot-suite && npm test && npm run build
```

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(spot-suite): polish empty states, mobile nav, README"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|------------------|------|
| New app in monorepo | 1 |
| Vite + React + wagmi + Tailwind | 1 |
| Aurora / glass | 1, 3 |
| ETH + OP + Base | 2, 3 |
| Existing Spot/Stream contracts | 2, 4, 5 |
| Spot allow/borrow/repay | 4 |
| Stream allow/claim/cancel | 5 |
| Sub fronts/subscribe/claim | 6 |
| Mobile nav | 1, 7 |
| Build green | every task |

## Notes for implementers

- Prefer `wagmi` `useReadContract` / `useWriteContract` / `useWaitForTransactionReceipt` over raw ethers.
- RainbowKit WalletConnect project ID: use env; if missing, still allow injected wallets (MetaMask).
- If `getSpotInfo` reverts on a chain (older deployment without interest), fall back to per-hash `borrowDetails` reads and hide APR.
- Do not import anything from deleted `fusen/` / `golem/` or remote GitHub at runtime; vendor ABIs in-repo.
---

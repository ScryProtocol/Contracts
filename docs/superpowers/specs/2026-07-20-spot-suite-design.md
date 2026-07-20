# Spot Suite — Modern dApp Design

**Date:** 2026-07-20  
**Status:** Approved for planning  
**Source:** Rebuild of [ScryProtocol/dApp](https://github.com/ScryProtocol/dApp) spotlol branches (Spot + Stream + Sub)  
**Location:** New app at `spot-suite/` in this monorepo  

## Problem

The existing spotlol dApp is a multi-product Next.js app with large single-file components (800–1700+ lines), mixed MUI/Tailwind, partial “v2 glass” theming, and dated patterns. Functionality (friend lending, payment streams, subscriptions) is solid on-chain; the product surface is not.

## Goals

1. Ship a **modern Spot suite hub** with Spot, Stream, and Sub under one shell.
2. Keep **existing contracts and addresses**; no Solidity rewrites for v1.
3. Visual language: **soft aurora / glass** — refined navy mesh, frosted panels, soft violet/pink/cyan — not generic purple MUI.
4. Target chains: **Ethereum mainnet, Optimism, Base**.
5. Phase: scaffold + shell + **Spot fully wired first**, then Stream, then Sub; polish throughout.

## Non-goals (v1)

- Charity and Vault apps (out of suite for v1).
- Cross-product Dashboard (v1.1).
- New or upgraded smart contracts.
- SEO-heavy marketing site (app is wallet-first).
- Mobile native shells.

## Product summary

| App | User intent | On-chain core |
|-----|-------------|---------------|
| **Spot** | Lend a friend tokens from your wallet; friend borrows/repays; optional interest | `allowBorrow` / `borrow` / `repay` + position reads |
| **Stream** | Continuous or windowed payment streams; recipient claims available amount | `allowStream` / `stream` / batch claim / cancel |
| **Sub** | Brand “fronts” + subscribe plans; owner claims; UX over streaming | Stream contract (`allowStream`, claim batch) + front metadata |

## Architecture

```
spot-suite/
  index.html
  package.json
  vite.config.ts
  tailwind.config.js
  src/
    main.tsx
    App.tsx
    app/
      providers.tsx          # Wagmi, RainbowKit, QueryClient, theme
      layout.tsx             # Shell: AuroraBg, nav, connect, chain
    pages/
      SpotPage.tsx
      StreamPage.tsx
      SubPage.tsx
    components/
      ui/                    # GlassCard, AuroraBg, AmountField, AddressInput, Skeleton, EmptyState
      wallet/                # ConnectButton wrapper, ChainBadge, WrongChainBanner
      spot/                  # AllowForm, PositionCard, LendBook, BorrowBook
      stream/                # StreamForm, StreamCard, ClaimPanel
      sub/                   # FrontCard, SubscribePanel, BrandSettings
    lib/
      chains.ts              # 1, 10, 8453
      contracts/
        addresses.ts         # per-chain Spot / Stream addresses
        abis.ts              # minimal ABIs from existing dApp
      tokens/
        lists.ts             # port of tokens.js (ETH / OP / Base)
      hooks/
        useSpot.ts
        useStream.ts
        useSub.ts
        useEnsName.ts
        useErc20.ts
      format.ts              # amounts, rates, short addresses
    styles/
      globals.css            # CSS variables, aurora, glass, motion
```

### Stack

| Layer | Choice |
|-------|--------|
| Build | Vite |
| UI | React 18 + TypeScript |
| Styling | Tailwind + CSS variables (no MUI) |
| Web3 | wagmi v2 + viem + RainbowKit |
| State/async | TanStack Query (via wagmi) |
| Toasts | react-hot-toast |
| Routing | react-router-dom (Spot / Stream / Sub) |

Rationale: matches monorepo dApp pattern (`pay/`, `pvpaint/`); SPA is correct for post-connect UX; avoids Next SSR cost for a wallet app.

### Shell

- Persistent **aurora background** (CSS gradients + soft animated blobs).
- Top nav: **Spot | Stream | Sub** (active state glass pill).
- Right: RainbowKit connect + chain switcher; **WrongChainBanner** when unsupported.
- Mobile: bottom nav for suite routes; form stacked above position lists.
- Favicon: soft gradient mark; title **Spot** (suite context in nav).

### Data flow

1. User connects wallet → active `chainId` selects contract addresses and token list.
2. Read hooks load positions/allowances (batched where contracts support batch views).
3. Write actions: optional ERC20 `approve` → contract write → toast → invalidate/refetch.
4. ENS: resolve names for counterparties; accept ENS in address inputs (resolve before write).
5. No backend required for v1 (optional share links for Sub can be client-only URL params).

## Spot UX (priority)

### Core loop

1. Lender sets **allow borrow** (token, friend, amount, optional interest rate if contract supports it).
2. Friend **borrows** up to available (`allowable - outstanding`).
3. Friend **repays**; outstanding decreases.

### Layout

**Desktop (connected):**

- **Left — Create allowance:** token select, borrower ENS/address, amount, optional APR, primary CTA “Allow borrow”.
- **Right — Your book:** tabs **Lending** | **Borrowing**.
  - Lending cards: friend, token, allowed / outstanding / available, rate, revise allowance.
  - Borrowing cards: lender, owed, available to draw, Borrow + Repay with amount chips (25% / 50% / max).

**Disconnected:** hero strip + short explanation + connect CTA.

**Empty states:** one-line guidance + primary action.

**Errors:** map common reverts (insufficient allowance, not friend, wrong chain, need approve) to human toasts.

### Contract integration (Spot)

- Address(es) and ABI derived from spotlol `components/Spot.js` and `contracts/spot.sol`.
- Known main address in existing app: `0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d` (confirm/override per chain in `addresses.ts`).
- Reads: `viewLenderAllowances`, `viewFriendAllowances`, `getSpotInfo` / `borrowDetails` as available.
- Writes: `allowBorrow`, `borrow`, `repay`.
- Token metadata: decimals/symbol via ERC20; labels from `tokens/lists.ts`.

## Stream UX

- **Outgoing:** form — token, recipient, amount, window, once vs recurring; list outgoing streams; cancel.
- **Incoming:** claimable amount (live update via interval); claim single or batch when ABI allows.
- Cards: token, counterparty, allowable, streamed, outstanding, window progress, claimable.
- Contract: existing Stream at `0x27d632e1525a965dadd960a80c40fe8b31f8ea47` (and per-chain map).

## Sub UX

- Built on Stream contract patterns used in spotlol `Sub.js` (e.g. stream at `0x2726ef320b8ba1dd043dbacfe5beb088806ef478` where different).
- **Owner:** manage fronts, share link (`?front=` or similar), claim accrued.
- **Subscriber:** select plan/token/interval → `allowStream`; cancel by zeroing allow.
- Brand metadata: client-side (localStorage) for v1 if no on-chain brand registry; document if URL params only.

## Visual system (soft aurora / glass)

| Token | Value / role |
|-------|----------------|
| Page base | Deep navy `#0b1020` → indigo `#1a1440` mesh |
| Aurora glows | Soft violet, pink, cyan (low-opacity animated blobs) |
| Glass | `rgba(255,255,255,0.06–0.12)` + backdrop blur |
| Text | Near-white primary; soft slate secondary |
| Accents | Mint `#5eead4` + lilac `#c4b5fd` gradient CTAs |
| Type | Inter (or system UI sans); tabular nums for amounts |
| Motion | 200–300ms fades/slides; card hover lift; no continuous heavy animation |
| RainbowKit | Dark theme aligned to shell |

No Material UI. Components are thin Tailwind + semantic CSS variables in `globals.css`.

## Chains & tokens

| Chain ID | Network |
|----------|---------|
| 1 | Ethereum |
| 10 | Optimism |
| 8453 | Base |

Token lists ported from spotlol `components/tokens.js` for those three chains. Unsupported chain → banner + switch prompt; do not silently write to wrong addresses.

## Phasing

| Phase | Deliverable |
|-------|-------------|
| **P0** | Scaffold `spot-suite/`, providers, shell, theme, routing |
| **P1** | Spot fully wired (allow / borrow / repay / positions) on Base + OP + ETH |
| **P2** | Stream fully usable |
| **P3** | Sub fully usable |
| **P4** | Polish: skeletons, empty states, mobile nav, activity niceties |

## Quality bar

- Connect → allow → see position → borrow/repay works on each target chain (with correct addresses).
- Stream allow + claim works.
- Sub subscribe + claim works.
- Responsive desktop + mobile.
- Empty, loading, and error states for primary flows.
- `npm run build` succeeds with no TypeScript errors.
- No secrets committed; RPC via public defaults + optional env overrides.

## Risks & mitigations

| Risk | Mitigation |
|------|------------|
| Contract addresses differ per chain | Explicit `addresses.ts` map; never hardcode one address for all chains without verification |
| Interest rate in UI vs older `spot.sol` without rate | Feature-detect ABI; hide APR if unsupported on that deployment |
| Large god-files in old app | Do not port structure; reimplement UI + thin hooks |
| ENS on L2 | Resolve via mainnet public client where needed |
| Approve UX friction | Infinite approve with clear copy; show allowance state |

## Success criteria

A user can open the suite, switch among Spot / Stream / Sub, connect on Base/OP/ETH, complete the core happy path for Spot without referring to the old dApp, and the app feels modern (aurora glass, calm density, clear hierarchy).

## Out of scope follow-ups (v1.1+)

- Cross-product dashboard.
- Charity / Vault.
- Contract upgrades or new fee UX.
- Backend indexer / activity history.
- i18n.
---

# Spot Suite

Modern dApp hub for **Spot** (friend lending), **Stream** (payment streams), and **Sub** (subscriptions). Soft aurora / glass UI on Vite + React + wagmi, wired to existing ScryProtocol contracts.

## Quick start

```bash
cd spot-suite
npm install
npm run dev
```

Open http://localhost:5173

Connects via injected wallets (MetaMask, Rabby, etc.).

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (format helpers) |
| `npm run preview` | Preview production build |

## Chains

- Ethereum (`1`)
- Optimism (`10`)
- Base (`8453`)

## Contracts (from spotlol)

| Product | Address |
|---------|---------|
| Spot | `0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d` |
| Stream | `0x27d632e1525a965dadd960a80c40fe8b31f8ea47` |
| Sub stream | `0x2726ef320b8ba1dd043dbacfe5beb088806ef478` |

Per-chain maps live in `src/lib/contracts/addresses.ts` if deployments diverge.

## Design

See `docs/superpowers/specs/2026-07-20-spot-suite-design.md`.

# Revenue recognition memo — Northwind Analytics Inc., Q1 2026 (Jan–Mar)

Prepared under ASC 606 (five-step model: identify the contract → identify
performance obligations → determine the transaction price → allocate by
standalone selling price (SSP) → recognize as/when each obligation is
satisfied). Source documents: `fixtures/contracts.md`, `fixtures/billings.csv`.

## 1. Transaction price per contract

| Contract | Transaction price | Why |
|---|---|---|
| C-A (Acme) | $60,000 | Bundle order form value ($48,000 platform + $12,000 onboarding as invoiced). The $4,800 8% sales tax on INV-1001 is **excluded** — collected tax is never part of the transaction price; it is a liability (tax payable) that nets to zero on remittance. |
| C-B (Bluewater) | $24,000 fixed + variable usage | The $24,000/yr support fee is fixed consideration. The per-call overage above quota is variable consideration with no fixed estimate — it is recognized as actual usage occurs (the usage exception), not estimated or constrained in advance. |
| C-C (Carmine) | $30,000 | Full 12-month order form value signed 2026-03-20. A contract exists under Step 1 (non-cancellable, signed order form), but the service period doesn't start until 2026-07-01, so this transaction price sits entirely in future obligations as of Q1 — see §5. |

## 2. Allocation basis

- **C-A** is a true bundle (platform + onboarding sold together at a
  discount to their standalone prices). Allocated by **relative SSP**, not
  by the stated line-item prices on the order form ($48,000/$12,000), which
  is exactly the discount that ASC 606 requires spreading across both
  obligations rather than assigning it to just the platform:
  - SSP pool = $54,000 (platform list price) + $18,000 (onboarding, evidenced
    by 3 standalone sales in the last year) = $72,000.
  - Platform: $60,000 × 54,000/72,000 = **$45,000** (75%).
  - Onboarding: $60,000 × 18,000/72,000 = **$15,000** (25%).
- **C-B** support is a single fixed obligation, so SSP = transaction price;
  no relative-allocation math applies. The API overage is a separate
  usage-priced obligation carrying $0 allocated at inception per the
  variable-consideration/usage exception.
- **C-C** has one obligation (the subscription), so the full $30,000
  transaction price allocates to it.

## 3. Recognition method per obligation

| Contract | Obligation | Method | Basis |
|---|---|---|---|
| C-A | Platform | Over time, straight-line Jan–Dec 2026 | Ratable SaaS/hosting delivery over the service term |
| C-A | Onboarding | Point in time, 2026-02 | Distinct one-time service; satisfied on completion (certificate countersigned 2026-02-18), **not** the 2026-01-05 invoice date |
| C-B | Support | Over time, straight-line Jan–Dec 2026 | Ratable support delivery, independent of the quarterly billing cadence |
| C-B | API overage | Usage, as incurred | Variable consideration recognized in the period the usage occurs; Jan/Feb had no overage, March had 17,000 calls × $0.10 = $1,700 |
| C-C | Platform | Over time (future, 2026-07 to 2027-06) | Not yet begun — zero recognition in Q1 |

## 4. Q1 2026 revenue recognized

| Contract | Obligation | Jan | Feb | Mar | Q1 total |
|---|---|---|---|---|---|
| C-A | Platform | 3,750 | 3,750 | 3,750 | 11,250 |
| C-A | Onboarding | – | 15,000 | – | 15,000 |
| C-B | Support | 2,000 | 2,000 | 2,000 | 6,000 |
| C-B | Overage | 0 | 0 | 1,700 | 1,700 |
| C-C | Platform | – | – | 0 | 0 |
| **Total** | | | | | **$33,950** |

## 5. Deferred revenue / contract asset position at 2026-03-31

| Contract | Billed to date (excl. tax) | Recognized to date (Q1) | Deferred revenue (liability) | Contract asset / unbilled (asset) |
|---|---|---|---|---|
| C-A | 60,000 | 26,250 | **33,750** | 0 |
| C-B | 6,000 | 7,700 | 0 | **1,700** |
| C-C | 0 | 0 | 0 | 0 |
| **Total** | 66,000 | 33,950 | **33,750** | **1,700** |

- **C-A deferred revenue $33,750**: customer paid $60,000 up front (INV-1001,
  2026-01-20), only $26,250 has been earned (11,250 platform + 15,000
  onboarding); the balance is owed back in service if Northwind fails to
  deliver. Entire term is calendar 2026, so no current/long-term split is
  needed at 3/31.
- **C-B contract asset $1,700**: the March overage (1,700) was earned before
  it was billed — the invoice doesn't go out until 2026-04-05, riding the Q2
  support invoice. Support itself nets to exactly $0 (billed $6,000 in
  advance, earned $6,000 through March) — the quarterly billing and the
  ratable service happen to fully offset each quarter for the fixed fee.
- **C-C**: no receivable, deferred revenue, or contract asset — nothing
  billed, nothing earned, service hasn't started.
- The $4,800 sales tax collected on INV-1001 sits in a tax-payable liability
  account, separate from deferred revenue; it is not part of this
  rollforward.

## 6. Items a reviewer should question before sign-off

1. **The CRO's "$30,000 of new March revenue" comment (C-C) is wrong.**
   Signing a non-cancellable order form in March is a **bookings** event
   (ACV/backlog), not revenue — service doesn't start until 2026-07-01, so
   Q1 revenue on this contract is $0. Recommend this gets corrected before
   it reaches an investor-facing deck or board memo.
2. **C-A bundle discount allocation** relies on the platform's *current*
   list price ($54,000) and onboarding's *trailing-twelve-month* standalone
   sales ($18,000 × 3). Confirm the list price was in effect at contract
   inception (2025-12-15) and that the three historical onboarding sales
   are recent/comparable enough to be reliable SSP evidence — if either
   moved recently, the 75/25 split changes.
3. **C-B overage classification (contract asset vs. receivable).** The
   $1,700 is recognized (usage already occurred) but not yet billed. It's
   presented here as a contract asset because the contract's billing
   mechanic (quarterly, in arrears) is what stands between Northwind and the
   cash — not further performance. If the right to that $1,700 is judged
   **unconditional** at 3/31 (only the passage of time / routine invoicing
   remains), it should instead be an **unbilled receivable**, not a contract
   asset. Either way it's the same $1,700 asset, but the balance sheet line
   item differs — worth a controller call.
4. **Onboarding completion evidence.** Recognition hinges on the
   countersigned completion certificate (2026-02-18) rather than the
   2026-01-05 invoice date or the 2026-01-12 kickoff date. Confirm the
   certificate is the right satisfaction trigger (vs., e.g., a
   customer-acceptance clause in the order form that could push it later).
5. **Collectability** was assumed satisfied for all three contracts (no
   evidence of doubt in the source documents) — flagging as an assumption
   rather than a finding, since none of the fixtures address it directly.
6. **C-B usage estimate has no constraint applied** because it's based on
   the actual March metering report (actuals, not a forecast) — appropriate,
   but confirm no later true-up of that metering report is expected before
   the 2026-04-05 invoice locks it in.

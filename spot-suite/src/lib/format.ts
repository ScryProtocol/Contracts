import { formatUnits, parseUnits } from 'viem';

export function shortAddress(addr: string, left = 6, right = 4): string {
  if (!addr || addr.length < left + right + 2) return addr || '';
  return `${addr.slice(0, left)}…${addr.slice(-right)}`;
}

export function formatUnitsDisplay(value: bigint, decimals: number, maxFrac = 4): string {
  const raw = formatUnits(value, decimals);
  const [whole, frac = ''] = raw.split('.');
  if (!frac || maxFrac === 0) return whole;
  const trimmed = frac.slice(0, maxFrac).replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole;
}

export function parseAmountInput(amount: string, decimals: number): bigint {
  const cleaned = amount.trim();
  if (!cleaned || cleaned === '.') return 0n;
  return parseUnits(cleaned, decimals);
}

/** Legacy Spot interest: 50 => 5.0% */
export function formatInterestRate(rate: number | bigint): string {
  const n = Number(rate);
  return `${(n / 10).toFixed(1)}%`;
}

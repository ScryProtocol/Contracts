export function humanizeError(err: unknown): string {
  if (!err) return 'Something went wrong';
  const any = err as { shortMessage?: string; message?: string; cause?: { message?: string } };
  const msg = any.shortMessage || any.cause?.message || any.message || String(err);

  if (/user rejected|denied|User denied/i.test(msg)) return 'Transaction rejected in wallet';
  if (/insufficient funds|insufficient balance/i.test(msg)) return 'Insufficient balance for gas or amount';
  if (/allowance|transfer amount exceeds/i.test(msg)) return 'Token allowance too low — approve and try again';
  if (/Not enough allowable|not the friend/i.test(msg)) return 'Not enough credit line or not the approved borrower';
  if (/ENS|unregistered name/i.test(msg)) return 'Could not resolve ENS name';
  if (/network|chain/i.test(msg)) return 'Wrong network or RPC error — switch chain and retry';

  // Truncate huge reverts
  if (msg.length > 160) return `${msg.slice(0, 160)}…`;
  return msg;
}

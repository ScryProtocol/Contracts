import { useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Field, TextInput, TextSelect } from '@/components/ui/Field';
import { getTokens } from '@/lib/tokens/lists';
import { useStreamActions } from '@/lib/hooks/useStream';
import type { Address } from 'viem';

const WINDOWS = [
  { label: '1 hour', value: '3600' },
  { label: '1 day', value: '86400' },
  { label: '1 week', value: '604800' },
  { label: '30 days', value: '2592000' },
];

export function StreamForm({
  contractAddress,
  onDone,
}: {
  contractAddress?: Address;
  onDone?: () => void;
}) {
  const { chainId, isConnected } = useAccount();
  const tokens = getTokens(chainId);
  const { allowStream, isPending } = useStreamActions(contractAddress);

  const [token, setToken] = useState('');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [windowSec, setWindowSec] = useState('86400');
  const [once, setOnce] = useState(false);

  useEffect(() => {
    if (!token && tokens[0]) setToken(tokens[0].address);
  }, [tokens, token]);

  return (
    <GlassCard className="p-5 sm:p-6">
      <h2 className="text-lg font-bold text-white">Open a stream</h2>
      <p className="mt-1 text-sm text-slate-400">
        Allow a recipient to pull tokens over a time window. Toggle once for a single claim.
      </p>

      <form
        className="mt-5 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          await allowStream({
            token,
            recipient,
            amount,
            windowSeconds: windowSec,
            once,
          });
          onDone?.();
        }}
      >
        <Field label="Token">
          <TextSelect value={token} onChange={(e) => setToken(e.target.value)} required>
            {tokens.map((t) => (
              <option key={t.address} value={t.address}>
                {t.symbol}
              </option>
            ))}
          </TextSelect>
        </Field>

        <Field label="Recipient">
          <TextInput
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="0x… or ENS"
            required
          />
        </Field>

        <Field label="Amount">
          <TextInput
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </Field>

        <Field label="Window">
          <TextSelect value={windowSec} onChange={(e) => setWindowSec(e.target.value)}>
            {WINDOWS.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </TextSelect>
        </Field>

        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            checked={once}
            onChange={(e) => setOnce(e.target.checked)}
            className="rounded border-white/20 bg-black/30"
          />
          One-time stream
        </label>

        <Button type="submit" className="w-full" loading={isPending} disabled={!isConnected}>
          {isConnected ? 'Allow stream' : 'Connect wallet'}
        </Button>
      </form>
    </GlassCard>
  );
}

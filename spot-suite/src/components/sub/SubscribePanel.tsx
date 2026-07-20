import { useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { useSearchParams } from 'react-router-dom';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Field, TextInput, TextSelect } from '@/components/ui/Field';
import { getTokens } from '@/lib/tokens/lists';
import { useStreamActions } from '@/lib/hooks/useStream';
import { getSubStreamAddress } from '@/lib/contracts/addresses';
import { shortAddress } from '@/lib/format';

const PLANS = [
  { label: 'Weekly', window: '604800' },
  { label: 'Monthly', window: '2592000' },
  { label: 'Yearly', window: '31536000' },
];

export function SubscribePanel({ onDone }: { onDone?: () => void }) {
  const { chainId, isConnected } = useAccount();
  const tokens = getTokens(chainId);
  const subStream = getSubStreamAddress(chainId);
  const { allowStream, isPending } = useStreamActions(subStream);
  const [params] = useSearchParams();

  const [front, setFront] = useState('');
  const [token, setToken] = useState('');
  const [amount, setAmount] = useState('');
  const [windowSec, setWindowSec] = useState('2592000');

  useEffect(() => {
    const f = params.get('front');
    if (f) setFront(f);
  }, [params]);

  useEffect(() => {
    if (!token && tokens[0]) setToken(tokens[0].address);
  }, [tokens, token]);

  return (
    <GlassCard className="p-5 sm:p-6">
      <h2 className="text-lg font-bold">Subscribe</h2>
      <p className="mt-1 text-sm text-slate-400">
        Subscribe streams value to a front on a schedule. Cancel anytime by zeroing the allow.
      </p>

      <form
        className="mt-5 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          await allowStream({
            token,
            recipient: front,
            amount,
            windowSeconds: windowSec,
            once: false,
          });
          onDone?.();
        }}
      >
        <Field label="Front address">
          <TextInput
            value={front}
            onChange={(e) => setFront(e.target.value)}
            placeholder="0x…"
            required
          />
          {front && (
            <p className="mt-1 text-xs text-slate-500">Subscribing to {shortAddress(front, 8, 6)}</p>
          )}
        </Field>

        <Field label="Token">
          <TextSelect value={token} onChange={(e) => setToken(e.target.value)}>
            {tokens.map((t) => (
              <option key={t.address} value={t.address}>
                {t.symbol}
              </option>
            ))}
          </TextSelect>
        </Field>

        <Field label="Amount per period">
          <TextInput
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </Field>

        <Field label="Plan">
          <TextSelect value={windowSec} onChange={(e) => setWindowSec(e.target.value)}>
            {PLANS.map((p) => (
              <option key={p.window} value={p.window}>
                {p.label}
              </option>
            ))}
          </TextSelect>
        </Field>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" className="flex-1" loading={isPending} disabled={!isConnected}>
            Subscribe
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="flex-1"
            loading={isPending}
            disabled={!isConnected || !front || !token}
            onClick={async () => {
              await allowStream({
                token,
                recipient: front,
                amount: '0',
                windowSeconds: '0',
                once: false,
              });
              onDone?.();
            }}
          >
            Cancel sub
          </Button>
        </div>
      </form>
    </GlassCard>
  );
}

import { useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { useSearchParams } from 'react-router-dom';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Field, TextInput, TextSelect } from '@/components/ui/Field';
import { getTokens } from '@/lib/tokens/lists';
import { useSpotActions } from '@/lib/hooks/useSpot';

export function AllowForm({ onDone }: { onDone?: () => void }) {
  const { chainId, isConnected } = useAccount();
  const tokens = getTokens(chainId);
  const { allowBorrow, isPending } = useSpotActions();
  const [params] = useSearchParams();

  const [token, setToken] = useState('');
  const [customToken, setCustomToken] = useState('');
  const [friend, setFriend] = useState('');
  const [amount, setAmount] = useState('');
  const [interestRate, setInterestRate] = useState('0');

  useEffect(() => {
    const t = params.get('token');
    const f = params.get('friend');
    const a = params.get('amount');
    const i = params.get('interest');
    if (t) {
      const known = tokens.some((x) => x.address.toLowerCase() === t.toLowerCase());
      if (known) setToken(t);
      else {
        setToken('custom');
        setCustomToken(t);
      }
    }
    if (f) setFriend(f);
    if (a) setAmount(a);
    if (i) setInterestRate(i);
  }, [params, tokens]);

  useEffect(() => {
    if (!token && tokens[0]) setToken(tokens[0].address);
  }, [tokens, token]);

  const resolvedToken = token === 'custom' ? customToken : token;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await allowBorrow({
      token: resolvedToken,
      friend,
      amount,
      interestRate,
    });
    onDone?.();
  };

  const copyLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('spot', '1');
    url.searchParams.set('token', resolvedToken);
    url.searchParams.set('friend', friend);
    url.searchParams.set('amount', amount);
    url.searchParams.set('interest', interestRate);
    navigator.clipboard.writeText(url.toString());
  };

  return (
    <GlassCard className="p-5 sm:p-6">
      <h2 className="text-lg font-bold text-white">Allow a friend to borrow</h2>
      <p className="mt-1 text-sm text-slate-400">
        They pull tokens from your wallet up to the limit. Optional interest uses legacy units (50 = 5%).
      </p>

      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <Field label="Token">
          <TextSelect value={token} onChange={(e) => setToken(e.target.value)} required>
            <option value="">Select token</option>
            {tokens.map((t) => (
              <option key={t.address} value={t.address}>
                {t.symbol}
              </option>
            ))}
            <option value="custom">Custom address…</option>
          </TextSelect>
        </Field>

        {token === 'custom' && (
          <Field label="Custom token">
            <TextInput
              value={customToken}
              onChange={(e) => setCustomToken(e.target.value)}
              placeholder="0x…"
              required
            />
          </Field>
        )}

        <Field label="Borrower (address or ENS)">
          <TextInput
            value={friend}
            onChange={(e) => setFriend(e.target.value)}
            placeholder="vitalik.eth or 0x…"
            required
          />
        </Field>

        <Field label="Loan limit">
          <TextInput
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="100"
            required
          />
        </Field>

        <Field label="Interest rate (50 = 5%)" hint="Set 0 for interest-free spots">
          <TextInput
            type="number"
            min="0"
            step="1"
            value={interestRate}
            onChange={(e) => setInterestRate(e.target.value)}
          />
        </Field>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" className="flex-1" loading={isPending} disabled={!isConnected}>
            {isConnected ? 'Allow borrow' : 'Connect wallet'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="flex-1"
            onClick={() => {
              copyLink();
            }}
          >
            Copy link
          </Button>
        </div>
      </form>
    </GlassCard>
  );
}

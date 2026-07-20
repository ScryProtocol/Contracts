import { useCallback, useMemo } from 'react';
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi';
import type { Address, Hex } from 'viem';
import { streamAbi } from '@/lib/contracts/abis';
import { getStreamAddress } from '@/lib/contracts/addresses';
import { useErc20 } from './useErc20';
import { useResolveAddress } from './useResolveAddress';
import { parseAmountInput } from '@/lib/format';
import { humanizeError } from '@/lib/errors';
import toast from 'react-hot-toast';

export type StreamPosition = {
  hash: Hex;
  streamer: Address;
  recipient: Address;
  token: Address;
  symbol: string;
  decimals: number;
  totalStreamed: bigint;
  outstanding: bigint;
  allowable: bigint;
  window: bigint;
  timestamp: bigint;
  once: boolean;
  claimable: bigint;
};

export function useStreamPositions(contractAddress?: Address) {
  const { address, chainId } = useAccount();
  const stream = contractAddress ?? getStreamAddress(chainId);
  const enabled = Boolean(address && stream);

  const outgoingHashes = useReadContract({
    address: stream,
    abi: streamAbi,
    functionName: 'viewStreamerAllowances',
    args: address ? [address] : undefined,
    query: { enabled, refetchInterval: 10_000 },
  });

  const incomingHashes = useReadContract({
    address: stream,
    abi: streamAbi,
    functionName: 'viewRecipientAllowances',
    args: address ? [address] : undefined,
    query: { enabled, refetchInterval: 10_000 },
  });

  const allHashes = useMemo(() => {
    const set = new Set<Hex>();
    for (const h of outgoingHashes.data ?? []) set.add(h as Hex);
    for (const h of incomingHashes.data ?? []) set.add(h as Hex);
    return [...set];
  }, [outgoingHashes.data, incomingHashes.data]);

  const details = useReadContract({
    address: stream,
    abi: streamAbi,
    functionName: 'getStreamDetails',
    args: allHashes.length ? [allHashes] : undefined,
    query: { enabled: enabled && allHashes.length > 0, refetchInterval: 8_000 },
  });

  const positions = useMemo(() => {
    if (!details.data || !allHashes.length) return [] as StreamPosition[];
    const [availableAmounts, decimals, , symbols, rows] = details.data;
    return rows.map((d, i) => ({
      hash: allHashes[i],
      streamer: d.streamer,
      recipient: d.recipient,
      token: d.token,
      symbol: symbols[i] || 'TOKEN',
      decimals: Number(decimals[i] ?? 18),
      totalStreamed: d.totalStreamed,
      outstanding: d.outstanding,
      allowable: d.allowable,
      window: d.window,
      timestamp: d.timestamp,
      once: d.once,
      claimable: availableAmounts[i] ?? 0n,
    }));
  }, [details.data, allHashes]);

  const outgoing = useMemo(
    () => positions.filter((p) => address && p.streamer.toLowerCase() === address.toLowerCase()),
    [positions, address],
  );
  const incoming = useMemo(
    () => positions.filter((p) => address && p.recipient.toLowerCase() === address.toLowerCase()),
    [positions, address],
  );

  const isLoading =
    enabled &&
    (outgoingHashes.isLoading ||
      incomingHashes.isLoading ||
      (allHashes.length > 0 && details.isLoading));

  const refetch = useCallback(async () => {
    await Promise.all([outgoingHashes.refetch(), incomingHashes.refetch(), details.refetch()]);
  }, [outgoingHashes, incomingHashes, details]);

  return { outgoing, incoming, positions, isLoading, refetch, streamAddress: stream };
}

export function useStreamActions(contractAddress?: Address) {
  const { address, chainId } = useAccount();
  const publicClient = usePublicClient();
  const stream = contractAddress ?? getStreamAddress(chainId);
  const { getDecimals, ensureAllowance } = useErc20();
  const resolve = useResolveAddress();
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const { isLoading: isConfirming } = useWaitForTransactionReceipt({ hash });

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
      toast.success(label);
    } catch (e) {
      console.error(e);
      toast.error(humanizeError(e));
      throw e;
    }
  }, []);

  const allowStream = useCallback(
    async (opts: {
      token: string;
      recipient: string;
      amount: string;
      windowSeconds: string;
      once: boolean;
    }) => {
      if (!stream || !address || !publicClient) throw new Error('Connect wallet on a supported chain');
      await run(opts.amount === '0' ? 'Stream cancelled' : 'Stream allowed', async () => {
        const recipient = await resolve(opts.recipient);
        const token = (await resolve(opts.token)) as Address;
        const decimals = await getDecimals(token);
        const amount = parseAmountInput(opts.amount, decimals);
        const window = BigInt(parseInt(opts.windowSeconds || '0', 10) || 0);

        if (amount > 0n) {
          await ensureAllowance(token, stream, amount);
        }

        const tx = await writeContractAsync({
          address: stream,
          abi: streamAbi,
          functionName: 'allowStream',
          args: [token, recipient, amount, window, opts.once],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [stream, address, publicClient, resolve, getDecimals, ensureAllowance, writeContractAsync, run],
  );

  const claim = useCallback(
    async (token: Address, streamer: Address, recipient: Address) => {
      if (!stream || !publicClient) throw new Error('Connect wallet');
      await run('Claimed stream', async () => {
        const tx = await writeContractAsync({
          address: stream,
          abi: streamAbi,
          functionName: 'stream',
          args: [token, streamer, recipient],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [stream, publicClient, writeContractAsync, run],
  );

  const batchClaim = useCallback(
    async (hashes: Hex[]) => {
      if (!stream || !publicClient || !hashes.length) return;
      await run('Batch claimed', async () => {
        const tx = await writeContractAsync({
          address: stream,
          abi: streamAbi,
          functionName: 'batchStreamAvailableAllowances',
          args: [hashes],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [stream, publicClient, writeContractAsync, run],
  );

  const cancelStream = useCallback(
    async (token: Address, recipient: Address) => {
      await allowStream({
        token,
        recipient,
        amount: '0',
        windowSeconds: '0',
        once: false,
      });
    },
    [allowStream],
  );

  return {
    allowStream,
    claim,
    batchClaim,
    cancelStream,
    isPending: isPending || isConfirming,
  };
}

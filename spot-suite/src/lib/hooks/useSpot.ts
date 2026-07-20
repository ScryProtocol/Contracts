import { useCallback, useMemo } from 'react';
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi';
import { type Address, type Hex, zeroAddress } from 'viem';
import { spotAbi } from '@/lib/contracts/abis';
import { getSpotAddress } from '@/lib/contracts/addresses';
import { useErc20 } from './useErc20';
import { useResolveAddress } from './useResolveAddress';
import { parseAmountInput } from '@/lib/format';
import { humanizeError } from '@/lib/errors';
import toast from 'react-hot-toast';

export type SpotPosition = {
  hash: Hex;
  lender: Address;
  friend: Address;
  token: Address;
  symbol: string;
  decimals: number;
  allowable: bigint;
  outstanding: bigint;
  totalBorrowed: bigint;
  interestRate: bigint;
  available: bigint;
  updatedTotalOwed: bigint;
};

function emptyPositions(): SpotPosition[] {
  return [];
}

export function useSpotPositions() {
  const { address, chainId } = useAccount();
  const spot = getSpotAddress(chainId);
  const enabled = Boolean(address && spot);

  const lenderHashes = useReadContract({
    address: spot,
    abi: spotAbi,
    functionName: 'viewLenderAllowances',
    args: address ? [address] : undefined,
    query: { enabled, refetchInterval: 15_000 },
  });

  const friendHashes = useReadContract({
    address: spot,
    abi: spotAbi,
    functionName: 'viewFriendAllowances',
    args: address ? [address] : undefined,
    query: { enabled, refetchInterval: 15_000 },
  });

  const allHashes = useMemo(() => {
    const set = new Set<Hex>();
    for (const h of lenderHashes.data ?? []) set.add(h as Hex);
    for (const h of friendHashes.data ?? []) set.add(h as Hex);
    return [...set];
  }, [lenderHashes.data, friendHashes.data]);

  const info = useReadContract({
    address: spot,
    abi: spotAbi,
    functionName: 'getSpotInfo',
    args: allHashes.length ? [allHashes] : undefined,
    query: {
      enabled: enabled && allHashes.length > 0,
      refetchInterval: 15_000,
    },
  });

  const positions = useMemo(() => {
    if (!info.data || !allHashes.length) return emptyPositions();
    const [details, , updatedTotalOwed, decimalsArr, , symbols] = info.data;
    return details.map((d, i) => {
      const decimals = Number(decimalsArr[i] ?? 18n);
      const outstanding = d.outstanding;
      const allowable = d.allowable;
      const available = allowable > outstanding ? allowable - outstanding : 0n;
      return {
        hash: allHashes[i],
        lender: d.lender,
        friend: d.friend,
        token: d.token,
        symbol: symbols[i] || 'TOKEN',
        decimals,
        allowable,
        outstanding,
        totalBorrowed: d.totalBorrowed,
        interestRate: d.interestRate,
        available,
        updatedTotalOwed: updatedTotalOwed[i] ?? outstanding,
      } satisfies SpotPosition;
    });
  }, [info.data, allHashes]);

  const lending = useMemo(
    () => positions.filter((p) => address && p.lender.toLowerCase() === address.toLowerCase()),
    [positions, address],
  );
  const borrowing = useMemo(
    () => positions.filter((p) => address && p.friend.toLowerCase() === address.toLowerCase()),
    [positions, address],
  );

  const isLoading =
    enabled &&
    (lenderHashes.isLoading ||
      friendHashes.isLoading ||
      (allHashes.length > 0 && info.isLoading));

  const refetch = useCallback(async () => {
    await Promise.all([lenderHashes.refetch(), friendHashes.refetch(), info.refetch()]);
  }, [lenderHashes, friendHashes, info]);

  return { lending, borrowing, positions, isLoading, refetch, spotAddress: spot };
}

export function useSpotActions() {
  const { address, chainId } = useAccount();
  const publicClient = usePublicClient();
  const spot = getSpotAddress(chainId);
  const { getDecimals, ensureAllowance } = useErc20();
  const resolve = useResolveAddress();
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const { isLoading: isConfirming } = useWaitForTransactionReceipt({ hash });

  const run = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      try {
        await fn();
        toast.success(label);
      } catch (e) {
        console.error(e);
        toast.error(humanizeError(e));
        throw e;
      }
    },
    [],
  );

  const allowBorrow = useCallback(
    async (opts: {
      token: string;
      friend: string;
      amount: string;
      interestRate: string;
    }) => {
      if (!spot || !address || !publicClient) throw new Error('Connect wallet on a supported chain');
      await run('Allowance set', async () => {
        const friend = await resolve(opts.friend);
        const token = (await resolve(opts.token)) as Address;
        const decimals = token === zeroAddress ? 18 : await getDecimals(token);
        const amount = parseAmountInput(opts.amount, decimals);
        const interestRate = BigInt(parseInt(opts.interestRate || '0', 10) || 0);

        if (token !== zeroAddress && amount > 0n) {
          await ensureAllowance(token, spot, amount);
        }

        const tx = await writeContractAsync({
          address: spot,
          abi: spotAbi,
          functionName: 'allowBorrow',
          args: [token, friend, amount, interestRate],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [spot, address, publicClient, resolve, getDecimals, ensureAllowance, writeContractAsync, run],
  );

  const borrow = useCallback(
    async (token: Address, lender: Address, amountStr: string, decimals: number) => {
      if (!spot || !publicClient) throw new Error('Connect wallet on a supported chain');
      await run('Borrowed', async () => {
        const amount = parseAmountInput(amountStr, decimals);
        const tx = await writeContractAsync({
          address: spot,
          abi: spotAbi,
          functionName: 'borrow',
          args: [token, lender, amount],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [spot, publicClient, writeContractAsync, run],
  );

  const repay = useCallback(
    async (token: Address, lender: Address, amountStr: string, decimals: number) => {
      if (!spot || !publicClient) throw new Error('Connect wallet on a supported chain');
      await run('Repaid', async () => {
        const amount = parseAmountInput(amountStr, decimals);
        if (token !== zeroAddress) {
          await ensureAllowance(token, spot, amount);
        }
        const tx = await writeContractAsync({
          address: spot,
          abi: spotAbi,
          functionName: 'repay',
          args: [token, lender, amount],
        });
        await publicClient.waitForTransactionReceipt({ hash: tx });
      });
    },
    [spot, publicClient, ensureAllowance, writeContractAsync, run],
  );

  return {
    allowBorrow,
    borrow,
    repay,
    isPending: isPending || isConfirming,
  };
}

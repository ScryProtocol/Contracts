import { useCallback } from 'react';
import {
  useAccount,
  usePublicClient,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi';
import { maxUint256, type Address } from 'viem';
import { erc20Abi } from '@/lib/contracts/abis';

export function useErc20() {
  const { address } = useAccount();
  const publicClient = usePublicClient();
  const { writeContractAsync, data: hash, isPending } = useWriteContract();
  const { isLoading: isConfirming } = useWaitForTransactionReceipt({ hash });

  const getDecimals = useCallback(
    async (token: Address): Promise<number> => {
      if (!publicClient) return 18;
      try {
        return await publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: 'decimals',
        });
      } catch {
        return 18;
      }
    },
    [publicClient],
  );

  const ensureAllowance = useCallback(
    async (token: Address, spender: Address, amount: bigint) => {
      if (!publicClient || !address) throw new Error('Wallet not ready');
      const current = await publicClient.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [address, spender],
      });
      if (current >= amount) return;
      const tx = await writeContractAsync({
        address: token,
        abi: erc20Abi,
        functionName: 'approve',
        args: [spender, maxUint256],
      });
      await publicClient.waitForTransactionReceipt({ hash: tx });
    },
    [address, publicClient, writeContractAsync],
  );

  return {
    getDecimals,
    ensureAllowance,
    isPending: isPending || isConfirming,
  };
}

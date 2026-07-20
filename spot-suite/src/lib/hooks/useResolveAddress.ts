import { useCallback } from 'react';
import { isAddress, type Address, type Hex } from 'viem';
import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';

const ensClient = createPublicClient({
  chain: mainnet,
  transport: http('https://eth.llamarpc.com'),
});

export function useResolveAddress() {
  return useCallback(async (input: string): Promise<Address> => {
    const trimmed = input.trim();
    if (isAddress(trimmed)) return trimmed as Address;
    if (trimmed.includes('.')) {
      const resolved = await ensClient.getEnsAddress({ name: trimmed });
      if (!resolved) throw new Error('ENS not found');
      return resolved;
    }
    throw new Error('Invalid address or ENS');
  }, []);
}

export type { Hex };

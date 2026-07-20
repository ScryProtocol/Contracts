import { mainnet, optimism, base, type Chain } from 'wagmi/chains';

export const SUPPORTED_CHAIN_IDS = [1, 10, 8453] as const;
export type SupportedChainId = (typeof SUPPORTED_CHAIN_IDS)[number];

export const supportedChains = [mainnet, optimism, base] as const satisfies readonly [Chain, ...Chain[]];

export function isSupportedChain(chainId: number | undefined): chainId is SupportedChainId {
  return chainId === 1 || chainId === 10 || chainId === 8453;
}

export const chainLabel: Record<SupportedChainId, string> = {
  1: 'Ethereum',
  10: 'Optimism',
  8453: 'Base',
};

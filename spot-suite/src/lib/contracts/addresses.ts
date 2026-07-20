import type { Address } from 'viem';
import type { SupportedChainId } from '../chains';

/** Spot lend/borrow — from ScryProtocol/dApp spotlol Spot.js */
const SPOT = '0x6b8dcac6af8e93438cdb8eaeef2da95b8e9d372d' as Address;

/** Stream payments — from Stream.js */
const STREAM = '0x27d632e1525a965dadd960a80c40fe8b31f8ea47' as Address;

/** Sub uses a separate stream deployment in legacy Sub.js */
const SUB_STREAM = '0x2726ef320b8ba1dd043dbacfe5beb088806ef478' as Address;

export const SPOT_ADDRESS: Record<SupportedChainId, Address> = {
  1: SPOT,
  10: SPOT,
  8453: SPOT,
};

export const STREAM_ADDRESS: Record<SupportedChainId, Address> = {
  1: STREAM,
  10: STREAM,
  8453: STREAM,
};

export const SUB_STREAM_ADDRESS: Record<SupportedChainId, Address> = {
  1: SUB_STREAM,
  10: SUB_STREAM,
  8453: SUB_STREAM,
};

export function getSpotAddress(chainId: number | undefined): Address | undefined {
  if (chainId === 1 || chainId === 10 || chainId === 8453) return SPOT_ADDRESS[chainId];
  return undefined;
}

export function getStreamAddress(chainId: number | undefined): Address | undefined {
  if (chainId === 1 || chainId === 10 || chainId === 8453) return STREAM_ADDRESS[chainId];
  return undefined;
}

export function getSubStreamAddress(chainId: number | undefined): Address | undefined {
  if (chainId === 1 || chainId === 10 || chainId === 8453) return SUB_STREAM_ADDRESS[chainId];
  return undefined;
}

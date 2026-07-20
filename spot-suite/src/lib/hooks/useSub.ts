import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { isAddress } from 'viem';

const STORAGE_KEY = 'spot-suite:fronts';

export type Front = {
  address: Address;
  name: string;
  note?: string;
};

function loadFronts(): Front[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Front[];
    return parsed.filter((f) => f.address && f.name);
  } catch {
    return [];
  }
}

function saveFronts(fronts: Front[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fronts));
}

export function useSubFronts() {
  const [fronts, setFronts] = useState<Front[]>([]);

  useEffect(() => {
    setFronts(loadFronts());
  }, []);

  const addFront = useCallback((address: string, name: string, note?: string) => {
    if (!isAddress(address)) throw new Error('Invalid front address');
    if (!name.trim()) throw new Error('Name required');
    setFronts((prev) => {
      const next = [
        ...prev.filter((f) => f.address.toLowerCase() !== address.toLowerCase()),
        { address: address as Address, name: name.trim(), note },
      ];
      saveFronts(next);
      return next;
    });
  }, []);

  const removeFront = useCallback((address: Address) => {
    setFronts((prev) => {
      const next = prev.filter((f) => f.address.toLowerCase() !== address.toLowerCase());
      saveFronts(next);
      return next;
    });
  }, []);

  return { fronts, addFront, removeFront };
}

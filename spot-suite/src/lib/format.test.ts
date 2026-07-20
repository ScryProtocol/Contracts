import { describe, it, expect } from 'vitest';
import { shortAddress, formatUnitsDisplay, formatInterestRate } from './format';

describe('shortAddress', () => {
  it('shortens 0x addresses', () => {
    expect(shortAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234…5678');
  });
});

describe('formatUnitsDisplay', () => {
  it('formats with decimals', () => {
    expect(formatUnitsDisplay(1500000n, 6, 2)).toBe('1.5');
  });

  it('drops trailing zeros', () => {
    expect(formatUnitsDisplay(1000000n, 6, 4)).toBe('1');
  });
});

describe('formatInterestRate', () => {
  it('maps legacy units', () => {
    expect(formatInterestRate(50)).toBe('5.0%');
  });
});

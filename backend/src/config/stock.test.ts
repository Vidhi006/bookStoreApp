import { describe, expect, it } from 'vitest';
import { crossedIntoLowStock, isActiveLowStock } from './stock';

describe('isActiveLowStock', () => {
  it('only treats positive stock at or below the threshold as active', () => {
    expect(isActiveLowStock(4)).toBe(true);
    expect(isActiveLowStock(1)).toBe(true);
    expect(isActiveLowStock(0)).toBe(false);
    expect(isActiveLowStock(5)).toBe(false);
  });
});

describe('crossedIntoLowStock', () => {
  it('triggers when a decrease reaches the threshold', () => {
    expect(crossedIntoLowStock(7, 4)).toBe(true);
  });

  it('does not retrigger for further decreases within the low-stock cycle', () => {
    expect(crossedIntoLowStock(4, 3)).toBe(false);
    expect(crossedIntoLowStock(3, 2)).toBe(false);
    expect(crossedIntoLowStock(2, 1)).toBe(false);
  });

  it('triggers again after stock rises above the threshold and crosses it later', () => {
    expect(crossedIntoLowStock(8, 4)).toBe(true);
  });

  it('ignores increases, unchanged stock, and decreases that remain above threshold', () => {
    expect(crossedIntoLowStock(1, 8)).toBe(false);
    expect(crossedIntoLowStock(7, 7)).toBe(false);
    expect(crossedIntoLowStock(8, 5)).toBe(false);
  });
});

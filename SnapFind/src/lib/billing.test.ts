//! Entitlement math from docs/billing-plan.md: an active paid period wins,
//! a live 3-day trial counts as Plus, otherwise the account is Free
//! (1,000-image indexing limit; local search keeps working).

import { describe, expect, it } from 'vitest';

import {
  canImportMore,
  daysRemaining,
  effectiveTier,
  imageLimit,
  localEntitlement,
  type Entitlement,
} from './billing';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function ent(overrides: Partial<Entitlement>): Entitlement {
  return {
    tier: 'free',
    subscriptionStatus: 'trialing',
    trialEndsAt: null,
    currentPeriodEnd: null,
    ...overrides,
  };
}

describe('effectiveTier', () => {
  it('returns the paid tier while the period is active', () => {
    expect(
      effectiveTier(
        ent({
          tier: 'pro',
          subscriptionStatus: 'active',
          currentPeriodEnd: new Date(NOW + DAY).toISOString(),
        }),
        NOW,
      ),
    ).toBe('pro');
  });

  it('treats a live trial as Plus', () => {
    expect(effectiveTier(ent({ trialEndsAt: new Date(NOW + DAY).toISOString() }), NOW)).toBe(
      'plus',
    );
  });

  it('falls back to a still-live trial after a paid period lapses', () => {
    expect(
      effectiveTier(
        ent({
          tier: 'plus',
          subscriptionStatus: 'active',
          currentPeriodEnd: new Date(NOW - DAY).toISOString(),
          trialEndsAt: new Date(NOW + DAY).toISOString(),
        }),
        NOW,
      ),
    ).toBe('plus');
  });

  it('is Free after trial and paid period both lapse', () => {
    expect(
      effectiveTier(
        ent({
          tier: 'plus',
          subscriptionStatus: 'expired',
          currentPeriodEnd: new Date(NOW - DAY).toISOString(),
          trialEndsAt: new Date(NOW - DAY).toISOString(),
        }),
        NOW,
      ),
    ).toBe('free');
    expect(effectiveTier(null, NOW)).toBe('free');
  });

  it('local entitlement follows the same trial rule', () => {
    expect(effectiveTier(localEntitlement(new Date(NOW + DAY).toISOString()), NOW)).toBe('plus');
    expect(effectiveTier(localEntitlement(new Date(NOW - DAY).toISOString()), NOW)).toBe('free');
    expect(effectiveTier(localEntitlement(null), NOW)).toBe('free');
  });
});

describe('image limits', () => {
  it('caps Free at 1,000 and paid tiers unlimited', () => {
    expect(imageLimit('free')).toBe(1000);
    expect(canImportMore('free', 999)).toBe(true);
    expect(canImportMore('free', 1000)).toBe(false);
    expect(canImportMore('plus', 100000)).toBe(true);
    expect(canImportMore('pro', 100000)).toBe(true);
  });
});

describe('daysRemaining', () => {
  it('rounds up partial days and clamps at zero', () => {
    expect(daysRemaining(new Date(NOW + DAY / 2).toISOString(), NOW)).toBe(1);
    expect(daysRemaining(new Date(NOW - DAY).toISOString(), NOW)).toBe(0);
    expect(daysRemaining(null, NOW)).toBeNull();
  });
});

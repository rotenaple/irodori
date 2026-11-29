import { describe, expect, it } from 'vitest';
import { identityCanBleed, luminanceOfHex } from '../../../utils/processing/tintBlend';

const close = { tintedWeight: 1.2, coreWeight: 4, neutralTinter: false };
const chromaticIdentity = { isIdentity: true, groupHasHue: true, representativeHex: '#67475e' };
const whiteIdentity = { isIdentity: true, groupHasHue: false, representativeHex: '#ebebeb' };
const darkNeutralIdentity = { isIdentity: true, groupHasHue: false, representativeHex: '#4e4848' };
const tinted = { isIdentity: false, groupHasHue: true, representativeHex: '#9fccef' };

describe('luminanceOfHex', () => {
  it('separates light neutral surfaces from dark neutral-looking groups', () => {
    expect(luminanceOfHex('#ffffff')).toBeCloseTo(1, 2);
    expect(luminanceOfHex('#ebebeb')).toBeGreaterThan(0.35);
    expect(luminanceOfHex('#4e4848')).toBeLessThan(0.35);
    expect(luminanceOfHex('#b8b7b5')).toBeGreaterThan(0.35);
    expect(luminanceOfHex(undefined)).toBe(0);
    expect(luminanceOfHex('nonsense')).toBe(0);
  });
});

describe('identityCanBleed', () => {
  it('never suppresses an explicitly tinted group', () => {
    expect(identityCanBleed(tinted, { ...close, neutralTinter: true })).toBe(false);
  });

  it('keeps chromatic identity hues when a chromatic group is retinted', () => {
    expect(identityCanBleed(chromaticIdentity, close)).toBe(false);
  });

  it('suppresses light neutral identity groups so old-colour fringes take the new tint', () => {
    expect(identityCanBleed(whiteIdentity, close)).toBe(true);
  });

  it('keeps dark neutral-looking groups intact (e.g. a dark blue iris)', () => {
    // At tight grouping a dark blue iris can land in a mostly-neutral dark
    // group; it must not inherit the pale highlight's retint.
    expect(identityCanBleed(darkNeutralIdentity, close)).toBe(false);
  });

  it('lets a retinted achromatic group take fringes of chromatic neighbours', () => {
    expect(identityCanBleed(chromaticIdentity, { ...close, neutralTinter: true })).toBe(true);
  });

  it('does not let a distant tinted group flip a pixel deep inside another group', () => {
    const distant = { tintedWeight: 0.2, coreWeight: 4.5, neutralTinter: true };
    expect(identityCanBleed(whiteIdentity, distant)).toBe(false);
    expect(identityCanBleed(darkNeutralIdentity, distant)).toBe(false);
  });
});

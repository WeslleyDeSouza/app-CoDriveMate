import { shownSpeedKmh } from './vehicle-profile';

describe('shownSpeedKmh', () => {
  it('shows the OBD speed unchanged without a correction', () => {
    expect(shownSpeedKmh(42, 0)).toBe(42);
  });

  it('reads like the speedometer with a correction', () => {
    expect(Math.round(shownSpeedKmh(42, 7))).toBe(45);
  });

  it('keeps the correction within a plausible range', () => {
    expect(shownSpeedKmh(100, 50)).toBeCloseTo(115);
    expect(shownSpeedKmh(100, -50)).toBeCloseTo(90);
    expect(shownSpeedKmh(100, Number.NaN)).toBe(100);
  });

  it('stays at zero when standing', () => {
    expect(shownSpeedKmh(0, 7)).toBe(0);
  });
});

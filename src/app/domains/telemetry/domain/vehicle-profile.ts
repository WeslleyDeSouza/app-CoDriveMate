export type FuelType = 'petrol' | 'diesel';

/**
 * Everything that differs between vehicles. Rules read these values instead
 * of assuming a specific car, so a new vehicle is a new profile, not new code.
 */
export interface VehicleProfile {
  readonly name: string;
  readonly fuelType: FuelType;
  /** engine displacement in litres */
  readonly displacementL: number;
  /** tank size in litres, if known */
  readonly tankL: number | null;
  /** rpm where the red zone begins */
  readonly redlineRpm: number;
  /** highest rpm shown on the gauge */
  readonly maxRpm: number;
  /** km/h per 1000 rpm in each gear, empty if unknown */
  readonly gearRatios: readonly number[];
  /**
   * How many percent the car's own speedometer reads above the OBD speed. Only the
   * shown speed follows it, so the app matches the dashboard; every calculation
   * and the speed-limit check keep the real OBD value.
   */
  readonly speedoPct: number;
}

/** Plausible range of the speedometer correction in percent. */
export const SPEEDO_PCT_MIN = -15;
export const SPEEDO_PCT_MAX = 20;

/** The speed to show in km/h: the OBD speed adjusted to read like the car's speedometer. */
export function shownSpeedKmh(speedKmh: number, speedoPct: number): number {
  const pct = Number.isFinite(speedoPct)
    ? Math.min(SPEEDO_PCT_MAX, Math.max(SPEEDO_PCT_MIN, speedoPct))
    : 0;
  return Math.max(0, speedKmh * (1 + pct / 100));
}

export const XSARA_PICASSO: VehicleProfile = {
  name: 'Citroën Xsara Picasso',
  fuelType: 'petrol',
  displacementL: 1.8,
  tankL: 55,
  redlineRpm: 6000,
  maxRpm: 7000,
  gearRatios: [7.5, 13.5, 19.5, 26, 33],
  speedoPct: 0,
};

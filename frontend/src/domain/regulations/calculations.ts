// This module contains only the reviewed numeric branches. Every caller must
// retain the applicability and evidence gates in engine.ts.
export const nonNegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export const positive = (n: unknown): n is number => nonNegative(n) && n > 0;
export const integer = (n: unknown): n is number => positive(n) && Number.isInteger(n);
export const FAR = 4;
export const OSR = 0.075;
export const RESIDENTIAL_OPEN = 0.30;
export const PLANTING = 0.50;

export function classify(gfa: number, height: number) {
  return { large:gfa > 2000 || (height >= 15 && gfa > 1000), extraLarge:gfa >= 10000, highRise:height >= 23 };
}

/** Combined collective-residential branch: national MR55 has no BMA small-house exception. */
export function roadSetback(width: number, storeys: number, height: number, gfa: number, commercial = false) {
  const basic = width < 6 ? Math.max(0,3-width/2) : 0;
  const nationalTriggered = commercial || storeys > 2 || height > 8;
  const bmaLargeTriggered = classify(gfa,height).large;
  const special = nationalTriggered || bmaLargeTriggered
    ? width < 10 ? Math.max(0,6-width/2) : width <= 20 ? width/10 : 2
    : 0;
  return { fromBoundary:Math.max(basic,special), nationalTriggered,bmaLargeTriggered, fromCentre:width < 10 && (nationalTriggered||bmaLargeTriggered) ? 6 : width < 6 ? 3 : null };
}

export function boundaryRequirements(height: number, storeys: number, large: boolean, highAccess: boolean, smallHouse = false) {
  // Only the reviewed <=300 m² dwelling exception; openings still govern.
  return { around:highAccess ? 6 : height <= 15 ? smallHouse ? 0 : 1 : 2,
    opening: Math.max(height > 9 || storeys >= 3 ? 3 : 2, highAccess ? 6 : 0),
    large };
}

export function aggregate(statuses: readonly string[]): 'PASS'|'FAIL'|'UNKNOWN'|'NOT APPLICABLE' {
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('UNKNOWN')) return 'UNKNOWN';
  if (statuses.includes('PASS')) return 'PASS';
  return 'NOT APPLICABLE';
}

/** PageLayout's legacy fields keep their units; interchange conversions are explicit. */
export const inchesToPoints = (n) => n * 72;
export const pointsToInches = (n) => n / 72;
export const millimetersToInches = (n) => n / 25.4;
export const osfToInches = (n) => n / 254;
export const inchesToOsf = (n) => Math.round(n * 254);
export const osfToPoints = (n) =>
  inchesToPoints(osfToInches(n));
export const pointsToOsf = (n) =>
  inchesToOsf(pointsToInches(n));

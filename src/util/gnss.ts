import { GnssRecord } from 'types/sqlite';
import { GNSS, GnssFilter } from 'types/motionModel';
import { timeIsMostLikelyLight } from './daylight';
import { getConfig } from 'sqlite/config';
import * as turf from '@turf/turf';
import {
  GeoJSONMultiPolygon,
  ROUGH_MEXICO_POLYGON,
  ROUGH_USA_POLYGON,
} from 'polys/countries';

export const isGoodQualityGnssRecord = (
  gnss: GnssRecord,
  gnssFilter: GnssFilter,
): boolean => {
  let isValid = true;

  if ((!gnss.latitude && !gnss.longitude) || gnss.fix !== '3D') {
    return false;
  }

  for (const [key, value] of Object.entries(gnssFilter)) {
    if (typeof value === 'number') {
      switch (key) {
        case '3dLock':
          isValid = isValid && gnss.fix === '3D';
          break;
        case 'minSatellites':
          isValid =
            isValid && !!gnss.satellites_used && gnss.satellites_used >= value;
          break;
        case 'xdop':
        case 'ydop':
        case 'pdop':
        case 'hdop':
        case 'vdop':
        case 'tdop':
        case 'gdop':
          isValid = isValid && gnss[key] <= value;
          break;
        case 'eph':
          isValid = isValid && !!gnss.eph && gnss.eph <= value;
          break;
        default:
          break;
      }
    }
  }
  return isValid;
};

export function isCarParkedBasedOnGnss(gpsData: GnssRecord[]) {
  return !gpsData.some((gps: GnssRecord) => gps.speed > 4);
}

export async function isEnoughLightForGnss(gnss: GNSS | null) {
  const isLightCheckDisabled = await getConfig('isLightCheckDisabled');
  if (!gnss || !gnss.utc_time || isLightCheckDisabled) {
    return true;
  }
  return timeIsMostLikelyLight(
    new Date(gnss.utc_time),
    gnss.longitude,
    gnss.latitude,
  );
}

// On-device geo-gate for Beekeeper auto-enable. Only consulted when the
// enableBkCountryGating user-config flag is true. Polygons are rough hand-drawn
// boundaries — expect false negatives near borders and false positives over
// water. The list is intentionally small; adding countries requires a firmware
// release.
export function checkIfPointBelongsToConsentCountries(
  lat: number,
  lon: number,
) {
  const CONSENT_COUNTRIES_POLYS: GeoJSONMultiPolygon[] = [
    ROUGH_USA_POLYGON,
    ROUGH_MEXICO_POLYGON,
  ];
  return CONSENT_COUNTRIES_POLYS.some(country =>
    turf.booleanPointInPolygon([lon, lat], country),
  );
}

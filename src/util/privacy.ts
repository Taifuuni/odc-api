import KDBush from 'kdbush';
import { latLonToWebMercator } from './geomath';
interface Zone {
  lat: number;
  lon: number;
  radius: number;
}

const DEFAULT_RADIUS = 500;
let privateZones: KDBush | undefined;
const privacyZonesWithRadius: Zone[] = [];

const isWithinPrivacyZone = (
  zoneLat: number,
  zoneLon: number,
  zoneRadius: number,
  lat: number,
  lon: number,
) => {
  const R = 6371; // Earth's radius in kilometers
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const zoneLatInRadians = toRadians(zoneLat);
  const zoneLonInRadians = toRadians(zoneLon);
  const pointLatInRadians = toRadians(lat);
  const pointLonInRadians = toRadians(lon);

  const dLat = pointLatInRadians - zoneLatInRadians;
  const dLon = pointLonInRadians - zoneLonInRadians;

  // Haversine formula
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(zoneLatInRadians) *
      Math.cos(pointLatInRadians) *
      Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Distance in kilometers
  const distance = R * c;
  //Convert to meters and compare to radius
  return distance * 1000 <= zoneRadius;
};

export const isPrivateLocation = async (
  lat: number,
  lon: number,
): Promise<boolean> => {
  if (!lat || !lon) {
    return false;
  }
  const maxRadius = privacyZonesWithRadius.reduce(
    (acc, { radius }) => Math.max(acc, radius),
    0,
  );
  const { x, y } = latLonToWebMercator(lat, lon);
  const radius = maxRadius || DEFAULT_RADIUS;
  const scale = 1 / Math.cos((lat * Math.PI) / 180);
  const searchRadius = radius * scale;
  if (!privateZones) {
    return false;
  }
  const neighborIds = privateZones.within(x, y, searchRadius);
  for (const id of neighborIds) {
    const { lat: zoneLat, lon: zoneLon, radius } = privacyZonesWithRadius[id];
    if (isWithinPrivacyZone(zoneLat, zoneLon, radius, lat, lon)) {
      return true;
    }
  }
  return false;
};

export const anyPrivateZones = () => {
  return !!privateZones;
};

//Points are formatted as [lon, lat, radius]
export const setPrivateZones = (points: [number, number, number][]) => {
  privateZones = new KDBush(points.length);

  for (const point of points) {
    const [lon, lat, radius] = point;
    const { x, y } = latLonToWebMercator(lat, lon);
    const zoneToAdd = { lat, lon, radius: radius || DEFAULT_RADIUS };
    privacyZonesWithRadius.push(zoneToAdd);
    privateZones.add(x, y);
  }
  privateZones.finish();
};

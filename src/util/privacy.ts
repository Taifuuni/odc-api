import KDBush from 'kdbush';
import { latLonToWebMercator } from './geomath';
import { getConfig } from 'sqlite/config';
interface PPZ {
  x: number;
  y: number;
  radius: number;
}

const DEFAULT_RADIUS = 200;
let privateZones: KDBush | undefined;
const ppz: PPZ[] = [];

const isWithinPPZ = (
  ppz_x: number,
  ppz_y: number,
  ppz_r: number,
  x: number,
  y: number,
) => {
  const R = 6371; // Earth's radius in kilometers
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const lat1 = toRadians(ppz_x);
  const lon1 = toRadians(ppz_y);
  const lat2 = toRadians(x);
  const lon2 = toRadians(y);

  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;

  // Haversine formula
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const distance = R * c; // Distance in kilometers
  return distance * 1000 <= ppz_r;
};

export const isPrivateLocation = async (
  lat: number,
  lon: number,
): Promise<boolean> => {
  if (!lat || !lon) {
    return false;
  }
  const maxRadius = ppz.reduce((acc, { radius }) => Math.max(acc, radius), 0);
  const { x, y } = latLonToWebMercator(lat, lon);
  const radius = maxRadius || DEFAULT_RADIUS;
  console.log('privateZones on dashcam', privateZones);
  if (!privateZones) {
    return false;
  }
  const neighborIds = privateZones.within(x, y, radius);
  for (const id of neighborIds) {
    const { x: ppz_x, y: ppz_y, radius } = ppz[id];
    if (isWithinPPZ(ppz_x, ppz_y, radius, lat, lon)) {
      return true;
    }
  }
  return false;
};

//Points are formatted as [lon, lat, radius]
export const setPrivateZones = (points: [number, number, number][]) => {
  privateZones = new KDBush(points.length);

  for (const point of points) {
    const [lon, lat, radius] = point;
    const { x, y } = latLonToWebMercator(lat, lon);
    const ppzToAdd = { x: lat, y: lon, radius: radius || DEFAULT_RADIUS };
    ppz.push(ppzToAdd);
    privateZones.add(x, y);
  }
  privateZones.finish();
};
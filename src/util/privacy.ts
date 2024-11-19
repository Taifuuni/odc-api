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
  test_x: number,
  test_y: number,
) => {
  const dx = ppz_x - test_x;
  const dy = ppz_y - test_y;
  return Math.sqrt(dx ** 2 + dy ** 2) <= ppz_r;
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
  if (!privateZones) {
    return false;
  }
  const neighborIds = privateZones.within(x, y, radius);
  for (const id of neighborIds) {
    const { x: ppz_x, y: ppz_y, radius } = ppz[id];
    if (isWithinPPZ(ppz_x, ppz_y, radius, x, y)) {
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
    const ppzToAdd = { x, y, radius:radius || DEFAULT_RADIUS };
    ppz.push(ppzToAdd);
    privateZones.add(x, y);
  }
  privateZones.finish();
};

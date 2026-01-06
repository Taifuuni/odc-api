export type CacheListItem = { ts: number; lat: number; lon: number };

const CACHE_FILE_RE = /^(\d+)_(-?\d+(?:\.\d+)?)_(-?\d+(?:\.\d+)?)\.json$/;

export const parseCacheFilename = (filename: string): CacheListItem | null => {
  const m = CACHE_FILE_RE.exec(filename);
  if (!m) return null;

  const ts = Number(m[1]);
  const lat = Number(m[2]);
  const lon = Number(m[3]);

  if (
    !Number.isSafeInteger(ts) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon)
  )
    return null;

  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  return { ts, lat, lon };
};

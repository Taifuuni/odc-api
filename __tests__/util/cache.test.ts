import { parseCacheFilename } from '../../src/util/cache';

describe('parseCacheFilename', () => {
  test('parses <ts>_<lat>_<lon>.json', () => {
    const out = parseCacheFilename('1700000000000_37.7749_-122.4194.json');
    expect(out).not.toBeNull();
    expect(out!.ts).toBe(1700000000000);
    expect(out!.lat).toBeCloseTo(37.7749, 6);
    expect(out!.lon).toBeCloseTo(-122.4194, 6);
  });

  test('supports negative and integer coords', () => {
    const out = parseCacheFilename('123_-90_180.json');
    expect(out).toEqual({ ts: 123, lat: -90, lon: 180 });
  });

  test('returns null for non-json extension', () => {
    expect(parseCacheFilename('123_1_2.jpg')).toBeNull();
    expect(parseCacheFilename('123_1_2.jpeg')).toBeNull();
  });

  test('returns null for invalid format', () => {
    expect(parseCacheFilename('nope.json')).toBeNull();
    expect(parseCacheFilename('123_1.json')).toBeNull();
    expect(parseCacheFilename('123_1_2_3.json')).toBeNull();
    expect(parseCacheFilename('123_1_2')).toBeNull();
  });

  test('returns null for out-of-range lat/lon', () => {
    expect(parseCacheFilename('123_90.0001_0.json')).toBeNull();
    expect(parseCacheFilename('123_-90.0001_0.json')).toBeNull();
    expect(parseCacheFilename('123_0_180.0001.json')).toBeNull();
    expect(parseCacheFilename('123_0_-180.0001.json')).toBeNull();
  });

  test('returns null for ts not a safe integer', () => {
    // MAX_SAFE_INTEGER + 1
    expect(parseCacheFilename('9007199254740992_0_0.json')).toBeNull();
  });
});

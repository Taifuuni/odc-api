jest.mock('fs/promises', () => ({
  opendir: jest.fn(),
}));

jest.mock('../../src/config', () => ({
  DATA_CACHE_PATH: '/mock/cache',
  DATA_CACHE_MARKER: '/mock/cache.marker',
}));

jest.mock(
  'util/cache',
  () => ({
    parseCacheFilename: (name: string) => {
      const m = /^(\d+)_(-?\d+(?:\.\d+)?)_(-?\d+(?:\.\d+)?)\.json$/.exec(name);
      if (!m) return null;
      return {
        ts: Number(m[1]),
        lat: Number(m[2]),
        lon: Number(m[3]),
      };
    },
  }),
  { virtual: true },
);

type FakeDirEntry = {
  name: string;
  isFile: () => boolean;
};

function mkEnt(name: string, isFile = true): FakeDirEntry {
  return { name, isFile: () => isFile };
}

function getRouteHandler(router: any, method: 'get' | 'post', path: string) {
  const layer = router.stack.find(
    (l: any) => l.route?.path === path && l.route?.methods?.[method],
  );
  if (!layer) {
    throw new Error(
      `Route handler not found for ${method.toUpperCase()} ${path}`,
    );
  }
  return layer.route.stack[0].handle as (
    req: any,
    res: any,
  ) => Promise<void> | void;
}

function makeRes() {
  const res: any = {};
  res.statusCode = 200;
  res.body = undefined;

  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });

  res.json = jest.fn((body: any) => {
    res.body = body;
    return res;
  });

  return res;
}

describe('cache route: GET /list', () => {
  const { opendir } = require('fs/promises') as { opendir: jest.Mock };

  const cacheRouter = require('../../src/routes/cache').default;

  beforeEach(() => {
    opendir.mockReset();
  });

  test('returns only parsed json entries, filtered by since/until, sorted by ts', async () => {
    const close = jest.fn().mockResolvedValue(undefined);

    const entries: FakeDirEntry[] = [
      mkEnt('1700_1.1_2.2.json', true),
      mkEnt('1690_1.1_2.2.json', true),
      mkEnt('1710_1.1_2.2.jpeg', true),
      mkEnt('1720_1.1_2.2.json', false),
      mkEnt('badname.json', true),
      mkEnt('1705_-12.34_56.78.json', true),
    ];

    const fakeDir = {
      async *[Symbol.asyncIterator]() {
        for (const e of entries) yield e;
      },
      close,
    };

    opendir.mockResolvedValue(fakeDir);

    const handler = getRouteHandler(cacheRouter, 'get', '/list');

    const req = {
      query: {
        since: '1695',
        until: '1705',
      },
    };

    const res = makeRes();

    await handler(req, res);

    expect(opendir).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledTimes(1);
    expect(res.body).toEqual([
      { ts: 1700, lat: 1.1, lon: 2.2 },
      { ts: 1705, lat: -12.34, lon: 56.78 },
    ]);
  });

  test('when since/until are omitted, returns all valid parsed entries (sorted)', async () => {
    const close = jest.fn().mockResolvedValue(undefined);

    const entries: FakeDirEntry[] = [
      mkEnt('5_0_0.json', true),
      mkEnt('2_10.333_-10.444.json', true),
      mkEnt('3_1_1.jpg', true),
    ];

    const fakeDir = {
      async *[Symbol.asyncIterator]() {
        for (const e of entries) yield e;
      },
      close,
    };

    opendir.mockResolvedValue(fakeDir);

    const handler = getRouteHandler(cacheRouter, 'get', '/list');

    const req = { query: {} };
    const res = makeRes();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([
      { ts: 2, lat: 10.333, lon: -10.444 },
      { ts: 5, lat: 0, lon: 0 },
    ]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('if opendir throws, responds with 500', async () => {
    opendir.mockRejectedValue(new Error('Failed to list cached files'));

    const handler = getRouteHandler(cacheRouter, 'get', '/list');

    const req = { query: {} };
    const res = makeRes();

    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledTimes(1);
    expect(res.body).toEqual({ error: 'Error: Failed to list cached files' });
  });
});

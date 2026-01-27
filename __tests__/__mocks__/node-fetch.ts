const mockFetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    json: async () => ({}),
    text: async () => '',
    headers: {
      get: (param: string) => {
        if (param === 'etag') {
          return '1234567890abcdef';
        }
        return '';
      },
    },
  }),
);

class FetchError extends Error {
  code: unknown;
  type: string;
  constructor(
    message: string,
    type: string,
    systemError?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'FetchError';
    this.type = type;
    this.code = systemError?.code;
  }
}

class DummyHeaders {
  private map: Record<string, string>;

  constructor(init?: Record<string, string>) {
    this.map = {};
    if (init) {
      for (const [k, v] of Object.entries(init)) {
        this.map[k.toLowerCase()] = String(v);
      }
    }
  }

  get(name: string): string | null {
    return this.map[name.toLowerCase()] ?? null;
  }

  set(name: string, value: string) {
    this.map[name.toLowerCase()] = value;
  }

  has(name: string): boolean {
    return name.toLowerCase() in this.map;
  }

  entries() {
    return Object.entries(this.map);
  }
}

class DummyResponse {
  status: number;
  ok: boolean;
  headers: DummyHeaders;

  private _body: Buffer;

  constructor(
    body?: Buffer | string | Uint8Array,
    init?: {
      status?: number;
      headers?: Record<string, string>;
    },
  ) {
    this.status = init?.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.headers = new DummyHeaders(init?.headers);

    if (Buffer.isBuffer(body)) {
      this._body = body;
    } else if (typeof body === 'string') {
      this._body = Buffer.from(body);
    } else if (body instanceof Uint8Array) {
      this._body = Buffer.from(body);
    } else {
      this._body = Buffer.alloc(0);
    }
  }

  async json(): Promise<any> {
    return JSON.parse(this._body.toString('utf-8'));
  }

  async text(): Promise<string> {
    return this._body.toString('utf-8');
  }

  async buffer(): Promise<Buffer> {
    return this._body;
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    // Return a *detached copy* like real fetch does
    return this._body.buffer.slice(
      this._body.byteOffset,
      this._body.byteOffset + this._body.byteLength,
    ) as ArrayBuffer;
  }
}

module.exports = {
  __esModule: true,

  // 👇 override only the default fetch function
  default: mockFetch,

  // 👇 keep your custom error
  FetchError,

  Response: DummyResponse,
  Headers: DummyHeaders,
};

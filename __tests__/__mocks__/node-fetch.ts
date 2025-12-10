module.exports = jest.fn(() =>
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

module.exports.FetchError = FetchError;

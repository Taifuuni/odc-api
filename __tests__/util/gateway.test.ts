import { gatewayFetch, PROXY_URL_STATUS, PROXY_URL_SUBMIT } from 'util/gateway';

import fetch, { Response } from 'node-fetch';

jest.mock('util/lte', () => ({
  getUploadMode: jest.fn(() => 'app'), // Default to APP mode for tests
}));

const mockFetch = fetch as jest.Mock;

const TEST_WAIT_TIME_MS = 1;
const TEST_NUM_ATTEMPTS = 6;

describe('gatewayFetch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('successfully submits, polls, and returns a Response', async () => {
    // 1️⃣ submit response
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ jobId: 123 }),
    } as Response);

    // 2️⃣ first poll → still processing
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 202,
    } as Response);

    // 3️⃣ second poll → completed
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        status: 200,
        body: Buffer.from('hello').toString('base64'),
        headers: JSON.stringify({ 'content-type': 'text/plain' }),
      }),
    } as Response);

    const resp = await gatewayFetch(
      'https://example.com',
      {
        method: 'POST',
        body: 'hello',
      },
      TEST_WAIT_TIME_MS,
      TEST_NUM_ATTEMPTS,
    );

    expect(resp.status).toBe(200);
    expect(await resp.text()).toBe('hello');
    expect(resp.headers.get('content-type')).toBe('text/plain');

    // submit + 2 polls
    expect(mockFetch).toHaveBeenCalledTimes(3);

    // submit call
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      PROXY_URL_SUBMIT,
      expect.objectContaining({
        method: 'POST',
      }),
    );

    // status polls
    expect(mockFetch).toHaveBeenNthCalledWith(2, PROXY_URL_STATUS + '123', {
      method: 'GET',
    });
  });

  it('throws if submit fails', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    await expect(
      gatewayFetch(
        'https://example.com',
        { method: 'GET' },
        TEST_WAIT_TIME_MS,
        TEST_NUM_ATTEMPTS,
      ),
    ).rejects.toThrow('Gateway submit failed');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('throws if status endpoint returns non-ok (non-202)', async () => {
    mockFetch
      // submit
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ jobId: 456 }),
      })
      // status error
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

    await expect(
      gatewayFetch(
        'https://example.com',
        { method: 'GET' },
        TEST_WAIT_TIME_MS,
        TEST_NUM_ATTEMPTS,
      ),
    ).rejects.toThrow('Gateway status check failed');

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws if polling never yields a response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ jobId: 789 }),
    });

    // always return 202
    for (let i = 0; i < TEST_NUM_ATTEMPTS; i++) {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 202,
      });
    }

    await expect(
      gatewayFetch(
        'https://example.com',
        { method: 'GET' },
        TEST_WAIT_TIME_MS,
        TEST_NUM_ATTEMPTS,
      ),
    ).rejects.toThrow('No response received');

    expect(mockFetch).toHaveBeenCalledTimes(7);
  });
});

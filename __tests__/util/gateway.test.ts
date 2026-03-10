import {
  gatewayFetch,
  submitGatewayRequest,
  deleteGatewayStatus,
} from 'util/gateway';
import {
  addRequest,
  getPendingRequestCount,
  requestExists,
  getResponse,
  deleteResponse,
} from 'sqlite/gateway';
import { sleep } from 'util/api';

jest.mock('sqlite/gateway', () => ({
  addRequest: jest.fn(),
  getPendingRequestCount: jest.fn(),
  requestExists: jest.fn(),
  getResponse: jest.fn(),
  deleteResponse: jest.fn(),
}));

jest.mock('util/lte', () => ({
  getUploadMode: jest.fn(() => 'app'), // Default to APP mode for tests
}));

jest.mock('util/api', () => ({
  sleep: jest.fn(),
}));

const mockAddRequest = addRequest as jest.Mock;
const mockGetPendingRequestCount = getPendingRequestCount as jest.Mock;
const mockRequestExists = requestExists as jest.Mock;
const mockGetResponse = getResponse as jest.Mock;
const mockDeleteResponse = deleteResponse as jest.Mock;
const mockSleep = sleep as jest.Mock;

const TEST_WAIT_TIME_MS = 1;
const TEST_NUM_ATTEMPTS = 6;

describe('Gateway Internal Utility Functions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('submitGatewayRequest', () => {
    it('successfully submits a request', async () => {
      mockGetPendingRequestCount.mockResolvedValue(0);
      const payload = {
        method: 'POST',
        url: 'https://example.com',
        headers: { 'content-type': 'application/json' },
        body: 'encoded-body',
      };

      const result = await submitGatewayRequest(payload);

      expect(result).toHaveProperty('jobId');
      expect(mockAddRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: 'https://example.com',
          body: 'encoded-body',
        }),
      );
    });

    it('throws if too many pending requests', async () => {
      mockGetPendingRequestCount.mockResolvedValue(10); // MAX is 5
      await expect(
        submitGatewayRequest({ method: 'GET', url: 'A' }),
      ).rejects.toThrow('Too many pending requests');
    });
  });

  describe('deleteGatewayStatus', () => {
    it('deletes response and returns true if exists', async () => {
      mockGetResponse.mockResolvedValue({ status: 200 });
      const res = await deleteGatewayStatus(123);
      expect(res).toBe(true);
      expect(mockDeleteResponse).toHaveBeenCalledWith(123);
    });

    it('returns false if response does not exist', async () => {
      mockGetResponse.mockResolvedValue(null);
      const res = await deleteGatewayStatus(123);
      expect(res).toBe(false);
    });
  });

  describe('gatewayFetch', () => {
    it('submits, polls, and returns a Response', async () => {
      mockGetPendingRequestCount.mockResolvedValue(0);
      // first poll -> null (pending)
      mockGetResponse.mockResolvedValueOnce(null);

      // second poll -> 200
      const responsePayload = {
        status: 200,
        body: Buffer.from('hello').toString('base64'),
        headers: JSON.stringify({ 'content-type': 'text/plain' }),
      };
      mockGetResponse.mockResolvedValue(responsePayload);

      const resp = await gatewayFetch(
        'https://example.com',
        { method: 'POST', body: 'hello' },
        TEST_WAIT_TIME_MS,
        TEST_NUM_ATTEMPTS,
      );

      expect(resp.status).toBe(200);
      expect(await resp.text()).toBe('hello');
      expect(mockSleep).toHaveBeenCalledTimes(1);
      expect(mockDeleteResponse).toHaveBeenCalledWith(expect.any(Number));
    });

    it('throws if polling never yields a response', async () => {
      mockGetPendingRequestCount.mockResolvedValue(0);
      mockGetResponse.mockResolvedValue(null); // Always null until timeout

      await expect(
        gatewayFetch(
          'https://example.com',
          { method: 'GET' },
          1,
          3, // 3 attempts
        ),
      ).rejects.toThrow('No response received');
    });
  });
});

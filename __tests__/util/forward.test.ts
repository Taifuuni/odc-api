import * as forward from '../../src/util/forward';

// Guarantees that the time will be a known value
const TIME_OFFSET_SECONDS = 1000000000;

describe('forward util', () => {
  let processUptimeSpy: jest.SpyInstance;

  beforeEach(() => {
    forward.clearBandwidth();
    if (processUptimeSpy) {
      processUptimeSpy.mockRestore();
    }
  });

  it('should track bandwidth usage correctly', () => {
    expect(forward.bandwidthLimitExceeded()).toBe(false);
    forward.addBandwidthUsed(20 * 1024 * 1024);
    expect(forward.bandwidthLimitExceeded()).toBe(false);
    forward.addBandwidthUsed(20 * 1024 * 1024);
    expect(forward.bandwidthLimitExceeded()).toBe(false);
    forward.addBandwidthUsed(1);
    expect(forward.bandwidthLimitExceeded()).toBe(true);
  });

  it('should clear bandwidth', () => {
    forward.addBandwidthUsed(50 * 1024 * 1024);
    expect(forward.bandwidthLimitExceeded()).toBe(true);
    forward.clearBandwidth();
    expect(forward.bandwidthLimitExceeded()).toBe(false);
  });

  it('should not clear bandwidth if time limit has not passed', async () => {
    processUptimeSpy = jest.spyOn(process, 'uptime');

    // We don't know exactly when the module was loaded, but we can call
    // clearBandwidthIfEnoughTimePassed to set timeSinceLastClear to a known value.
    processUptimeSpy.mockReturnValue(TIME_OFFSET_SECONDS);
    await forward.clearBandwidthIfEnoughTimePassed();

    forward.addBandwidthUsed(50 * 1024 * 1024);
    expect(forward.bandwidthLimitExceeded()).toBe(true);

    // Simulate 1 hour passed (3600 seconds)
    processUptimeSpy.mockReturnValue(TIME_OFFSET_SECONDS + 3600);
    await forward.clearBandwidthIfEnoughTimePassed();

    // Should NOT be cleared because TIME_LIMIT is 24 hours (86400 seconds)
    expect(forward.bandwidthLimitExceeded()).toBe(true);
  });

  it('should clear bandwidth if time limit has passed', async () => {
    processUptimeSpy = jest.spyOn(process, 'uptime');

    // Initialize timeSinceLastClear to a known value
    processUptimeSpy.mockReturnValue(TIME_OFFSET_SECONDS);
    await forward.clearBandwidthIfEnoughTimePassed();

    forward.addBandwidthUsed(50 * 1024 * 1024);
    expect(forward.bandwidthLimitExceeded()).toBe(true);

    // Simulate 25 hours passed (25 * 3600 = 90000 seconds)
    processUptimeSpy.mockReturnValue(TIME_OFFSET_SECONDS + 90000);
    await forward.clearBandwidthIfEnoughTimePassed();

    expect(forward.bandwidthLimitExceeded()).toBe(false);
  });
});

// Bandwidth limits are only for the /forward endpoint
const MEGABYTES = 1024 * 1024;
const BANDWIDTH_LIMIT = 40 * MEGABYTES;

const HOURS_IN_SECONDS = 60 * 60;
const TIME_LIMIT = 24 * HOURS_IN_SECONDS;

let bandwidthUsed = 0;
let timeSinceLastClear = process.uptime();

export const bandwidthLimitExceeded = () => {
  return bandwidthUsed > BANDWIDTH_LIMIT;
};

export const addBandwidthUsed = (bandwidth_bytes: number) => {
  bandwidthUsed += bandwidth_bytes;
};

export const clearBandwidth = () => {
  bandwidthUsed = 0;
};

export const clearBandwidthIfEnoughTimePassed = () => {
  const currentUptime = process.uptime();
  if (currentUptime - timeSinceLastClear > TIME_LIMIT) {
    clearBandwidth();
    timeSinceLastClear = currentUptime;
  }
};

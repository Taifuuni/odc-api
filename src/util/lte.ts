import https from 'https';
import { promises as fs, existsSync } from 'fs';
import { getValueFromRedis, RedisLTEKeys } from 'util/redis';
import { uploadFileToS3 } from './fileUpload';

import * as os from 'os';
import { isWifiClientHealthy } from 'services/wifiClientService';
import { promiseExec } from 'util/common';
import { getConfig } from 'sqlite/config';
import { UPLOAD_MODE_KEY } from 'types/motionModel';
import path from 'path';

export const BASE_URL = 'https://hivemapper.com';
export const LTE_INTERFACE_NAME = 'wwan0';

export async function isLTEServiceEnabled() {
  try {
    await promiseExec('systemctl is-enabled lte');
    return true;
  } catch (e) {
    return false;
  }
}

export async function isInternetHealthy() {
  return (await isLTEHealthy()) || isWifiClientHealthy();
}

export async function isLTEHealthy() {
  let result = false;
  try {
    result = (await getValueFromRedis(RedisLTEKeys.LTE_HEALTHY)) === 'True';
  } catch (e) {
    console.log('Error getting LTE health status', e);
  }
  return result;
}

export function getIPAddressForLTE() {
  const interfaces = os.networkInterfaces();

  const interfaceInfo = interfaces[LTE_INTERFACE_NAME];
  if (!interfaceInfo) {
    return null; // Interface does not exist
  }

  for (const iface of interfaceInfo) {
    if (iface.family === 'IPv4') {
      return iface.address; // Return the IPv4 address
    }
  }

  return null; // No IPv4 address found
}

export function getAgent() {
  const localIP = getIPAddressForLTE();

  // Optimized agent configuration for upload performance
  const agentOptions = {
    localAddress: localIP || undefined,
    keepAlive: true,
    keepAliveMsecs: 30000,
    maxSockets: 10,
    maxFreeSockets: 5,
    timeout: 60000,
    freeSocketTimeout: 15000,
  };

  if (localIP) {
    return new https.Agent(agentOptions);
  } else {
    console.error('Could not determine current wwan0 IP address.');
    return new https.Agent(agentOptions);
  }
}

export async function unlinkIfExists(filepath: string) {
  try {
    await fs.unlink(filepath);
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && e.code !== 'ENOENT') {
      throw e;
    }
  }
}

let lastUploadLogTimestamp = 0;

export async function uploadLogsIfIntervalPassed(
  logs: string[],
  intervalMs: number,
): Promise<void> {
  const currentTime = Date.now();
  if (
    !lastUploadLogTimestamp ||
    currentTime - lastUploadLogTimestamp > intervalMs
  ) {
    lastUploadLogTimestamp = currentTime;

    for (const logFilePath of logs) {
      for (const logFilePattern of [
        logFilePath,
        logFilePath + '.1',
        logFilePath + '.2',
      ]) {
        try {
          const result = await uploadFileToS3(
            logFilePattern,
            path.basename(logFilePattern),
            'bee',
          );

          if (!result.success) {
            console.log(
              `uploading of ${logFilePattern} failed: ${result.error}`,
            );
            continue;
          }

          // Clear the log file after successful upload
          if (logFilePattern.endsWith('.log')) {
            // Truncate to avoid invalidating the file handle
            await fs.writeFile(logFilePattern, '', {
              encoding: 'utf-8',
            });
          } else {
            // For rotated logs, we can just unlink them
            await unlinkIfExists(logFilePattern);
          }
        } catch (e: unknown) {
          console.log('Error uploading log', e);
        }
      } // for logfilePattern
    } // for logfilePath
  }
}

export const getLTEServiceStatus = async () => {
  const operator = await getValueFromRedis(RedisLTEKeys.OPERATOR);
  const apn = await getValueFromRedis(RedisLTEKeys.APN);
  const protocol = await getValueFromRedis(RedisLTEKeys.PROTOCOL);
  const pin_status = await getValueFromRedis(RedisLTEKeys.PIN_STATUS);
  const iccid = await getValueFromRedis(RedisLTEKeys.ICCID);
  const imeisv = await getValueFromRedis(RedisLTEKeys.IMEISV);
  const imei = await getValueFromRedis(RedisLTEKeys.IMEI);

  return {
    operator,
    apn,
    protocol,
    pin_status,
    iccid,
    imeisv,
    imei,
  };
};

export const getUploadMode = async () => {
  return await getConfig(UPLOAD_MODE_KEY, true);
};

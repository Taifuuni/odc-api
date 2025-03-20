import { promisify } from "util";
import { exec } from 'child_process';
import https from 'https';
import { promises as fs, existsSync } from 'fs';
import { getUtcTimestampString } from 'util/index';
import { getValueFromRedis, RedisLTEKeys } from 'util/redis';

import fetch from 'node-fetch';
import * as os from 'os';
import { callHmApi } from "./api";

export const BASE_URL = 'https://hivemapper.com';

export const promiseExec = promisify(exec);
export async function isLTEServiceEnabled() {
    try {
        await promiseExec('systemctl is-enabled lte');
        return true;
    } catch(e) {
        return false;
    }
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
    const interfaceName = 'wwan0';
    const interfaces = os.networkInterfaces();

    const interfaceInfo = interfaces[interfaceName];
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
    if (localIP) {
        return new https.Agent({ localAddress: localIP });
    } else {
        console.error('Could not determine current wwan0 IP address.');
        return new https.Agent();
    }
}

export async function unlinkIfExists(filepath: string) {
    try {
        await fs.unlink(filepath);
    } catch (e: any) {
        if (e.code !== 'ENOENT') {
            throw e;
        }
    }
}

let lastUploadLogTimestamp = 0;

export async function uploadLogIfIntervalPassed(filePath: string, intervalMs: number): Promise<boolean> {
    const currentTime = Date.now();
    if (!lastUploadLogTimestamp || (currentTime - lastUploadLogTimestamp > intervalMs)) {
        lastUploadLogTimestamp = currentTime;

        try {
            const companionDebugUrl = '/companion/debug/';
            let logFileContent = await fs.readFile(filePath, { encoding: 'utf-8' });
            
            let distFileName = `odc-api-${getUtcTimestampString()}.log`
            let response = await callHmApi(companionDebugUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    log: logFileContent,
                    folder: 'bee',
                    name: distFileName,
                }),
            });
        
            if (!response.ok) {
                console.log(`uploadLog status: ${response.status}, statusText: ${response.statusText}`);
                return false;
            } else {
                console.log(`Successfully uploaded  ${filePath} to bee/${distFileName}`);
                const prevFilePath = filePath + '.1';
                if (existsSync(prevFilePath)) {
                    logFileContent = await fs.readFile(prevFilePath, { encoding: 'utf-8' });
            
                    distFileName += '.1';
                    response = await callHmApi(companionDebugUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            log: logFileContent,
                            folder: 'bee',
                            name: distFileName,
                        }),
                    });
                    if (response.ok) {
                        console.log(`Successfully uploaded  ${prevFilePath} to bee/${distFileName}`);
                        unlinkIfExists(prevFilePath);
                    }
                }
            }
            return true;
        } catch (e: unknown) {
            console.log('Error uploading log', e);
            return false;
        }
    }
    return false;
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
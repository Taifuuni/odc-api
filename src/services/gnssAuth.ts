import { IService } from '../types';
import { getAsync, getSensorDb } from 'sqlite';
import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { readFileSync } from 'fs';
import fetch from 'node-fetch';
import { BASE_URL, getAgent } from 'util/lte';
import {
  getAuthCookie,
  getLastFleetId,
  passCookieToStorage,
  passLastFleetIdToStorage,
  passUserInfoToStorage,
} from './getFrameKmsService';
import { callHmApi } from 'util/api';
import { BEEKEEPER_PLUGIN, CMD } from 'config/bee';
import { execSync } from 'child_process';
import { isWifiDevice } from 'util/wifiModel';

interface IApiOptions {
  headers?: Record<string, string>;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  endpoint: string;
  host?: string;
  maxRetries?: number;
  retryDelay?: number;
  body?: any;
}

const MAX_RETRIES = 3;
const DELAY = 300; // ms

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// TODO: reuse callHmApi
export const callApi = async <T>({
  endpoint,
  method,
  host = BASE_URL,
  maxRetries = MAX_RETRIES,
  retryDelay = DELAY,
  ...customConfig
}: IApiOptions): Promise<T> => {
  let lastError: any;

  const config = {
    ...customConfig,
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(customConfig.headers as Record<string, string>),
    },
    agent: getAgent(),
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      console.log(`FROM API sending request to: ${host}${endpoint}`, {
        host,
        attempt: attempt + 1,
      });

      const response = await fetch(`${host}${endpoint}`, config);
      console.log('FROM API response:', response);

      if (!response.ok) {
        const error = new Error(
          `FROM API HTTP error! status: ${response.status}`,
        ) as Error & { status?: number };
        error.status = response.status;
        throw error;
      }

      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const respJson = await response.json();
        console.log('FROM API response json:', respJson);
        // prettier-ignore
        const setCookie = response.headers.raw()['set-cookie'][0].split(';')[0].replace("\"", "");
        console.log('Cookie is set!');
        return setCookie as unknown as T;
      } else {
        const textResponse = await response.text();
        return textResponse as unknown as T;
      }
    } catch (error: any) {
      console.log(`FROM API attempt ${attempt + 1} failed:`, error);
      lastError = error;

      if (host === BASE_URL && error?.status === 403) {
        throw error;
      }

      if (attempt < maxRetries) {
        console.log(`FROM API Retrying to send request in ${retryDelay}ms...`);
        await sleep(retryDelay);
      }
    }
  }

  throw lastError;
};

let forceGnssAuth = true; // Should always get a new cookie on boot if beekeeper enabled
export const forceGnssLogin = async () => {
  forceGnssAuth = true;
};

const lastAuth = new Date(Date.now() - 6 * 60 * 1000);
const authenticateWithHivemapper = async (cookie: string) => {
  if (Date.now() - lastAuth.getTime() < 5 * 60 * 1000) {
    console.log('GNSS Auth - Skipping authentication with Hivemapper');
    return true;
  }

  const fetchRes = await callHmApi(
    '/companion/session',
    {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    },
    true,
  );

  if (fetchRes.status !== 200) {
    console.error(
      'GNSS Auth - Error fetching session from Hivemapper:',
      fetchRes.statusText,
    );
    return false;
  }

  const fetchJson: any = await fetchRes.json();
  if (fetchJson?.loginProvider !== 'gnss') {
    console.log(
      'GNSS Auth - Invalid login provider:',
      fetchJson?.loginProvider,
    );
    return false;
  }

  console.log('Authenticated with Hivemapper');
  console.log('Username is', fetchJson?.username || 'unknown');

  await passUserInfoToStorage(
    JSON.stringify({
      cookie,
      sessionResponse: fetchJson,
    }),
  );
  lastAuth.setTime(Date.now());
  return true;
};

export async function getGnssAuthCredentials() {
  let gnssAuth = [];

  try {
    gnssAuth = (await getAsync(
      'SELECT buffer, buffer_hash, gnss_session_id, signature FROM gnss_auth ORDER BY id DESC LIMIT 1',
      [],
      await getSensorDb(),
    )) as any[];
  } catch (e) {
    console.error('Error fetching gnss auth data:', e);
  }

  if (gnssAuth.length === 0) {
    console.log('GNSS Auth - No gnss auth data found');
    return;
  }

  if (
    gnssAuth[0].buffer === null ||
    gnssAuth[0].buffer_hash === null ||
    gnssAuth[0].session_id === null ||
    gnssAuth[0].signature === null
  ) {
    console.log('GNSS Auth - Missing gnss auth data fields');
    return;
  }

  const gnssAuthPublicKeyPem = readFileSync(
    '/data/keys/gnss_auth_pubkey.pem',
    'utf8',
  );
  const base64PublicKey = Buffer.from(gnssAuthPublicKeyPem, 'utf8').toString(
    'base64',
  );

  return {
    gnssAuthPublicKey: base64PublicKey,
    gnssAuthSignature: gnssAuth[0].signature,
    gnssAuthSessionId: gnssAuth[0].gnss_session_id,
    gnssAuthBuffer: gnssAuth[0].buffer,
    gnssAuthBufferHash: gnssAuth[0].buffer_hash,
  };
}

export const getFleetId = async () => {
  const result = await fetch(`http://127.0.0.1:8000/info`, {
    method: 'GET',
  });
  if (!result.ok) {
    console.error('Error fetching fleetId:', result.statusText);
    return;
  }

  return result.json() as Promise<{ fleetId: string | null }>;
};

export const isBKEnabledAndLteDevice = async () => {
  if (await isWifiDevice()) {
    //If the device is a wifi device, we don't need to check for Beekeeper plugin always let app's username upload fkms
    return false;
  }
  const pluginEnabled =
    (await getAllPluginsForState(PluginState.ENABLED)) || [];
  console.log('Enabled plugins:', pluginEnabled);
  return pluginEnabled.includes(BEEKEEPER_PLUGIN);
};

export const clearGnssAuth = async () => {
  await passCookieToStorage('');
  await passUserInfoToStorage('');
  await passLastFleetIdToStorage('');
};

let busy = false;
export const GnssAuthService: IService = {
  execute: async () => {
    if (!busy) {
      try {
        busy = true;
        const beekeeperEnabled = await isBKEnabledAndLteDevice();
        console.log('GNSS Auth - Beekeeper enabled:', beekeeperEnabled);
        if (!beekeeperEnabled) {
          console.log('GNSS Auth - Beekeeper plugin not enabled');
          return;
        }

        const fleetIdResponse = await getFleetId();
        if (fleetIdResponse && fleetIdResponse.fleetId === null) {
          console.log('GNSS Auth - fleetId is null, clearing authentication');
          await clearGnssAuth();
          return;
        }

        const lastFleetId = JSON.parse((await getLastFleetId()) || '{}');
        console.log(
          `GNSS Auth - FleetId response: ${fleetIdResponse?.fleetId}, last fleetId: ${lastFleetId?.fleetId}`,
        );
        if (
          fleetIdResponse &&
          fleetIdResponse.fleetId &&
          fleetIdResponse.fleetId !== lastFleetId.fleetId
        ) {
          console.log(
            `GNSS Auth - FleetId changed, ${lastFleetId?.fleetId} to ${fleetIdResponse.fleetId}, clearing credentials`,
          );
          await clearGnssAuth();
          await passLastFleetIdToStorage(JSON.stringify(fleetIdResponse));
        }

        const oldCookie = await getAuthCookie();
        if (forceGnssAuth) {
          console.log(
            'GNSS Auth - Forcing GNSS Auth by skipping old cookie check',
          );
        } else if (oldCookie && (await authenticateWithHivemapper(oldCookie))) {
          console.log(
            'GNSS Auth - Already authenticated with Hivemapper, cookie still works',
          );
          return;
        }

        const gnssAuthCredentials = await getGnssAuthCredentials();

        if (!gnssAuthCredentials) {
          console.log('GNSS Auth - No gnss auth credentials found');
          return;
        } else if (!fleetIdResponse || !fleetIdResponse.fleetId) {
          console.log('GNSS Auth - No fleetId found');
          return;
        } else {
          console.log('GNSS Auth - Fetching device session token');

          let gnssAuthJson = {};

          try {
            gnssAuthJson = JSON.stringify({
              ...gnssAuthCredentials,
              deviceFleetHash: fleetIdResponse.fleetId,
            });
          } catch (error) {
            console.error('GNSS Auth - Error parsing gnssAuthCredentials');
            return;
          }

          const result: any = await callApi({
            endpoint: '/api/auth/gnss',
            method: 'POST',
            host: BASE_URL,
            body: gnssAuthJson,
          });

          if (!result || !result.includes || !result.includes('connect.sid')) {
            console.log(
              'GNSS Auth - Error fetching device session token',
              result,
            );
            return;
          }

          if (!(await authenticateWithHivemapper(result))) {
            console.log('GNSS Auth - Failed to authenticate with Hivemapper');
            return;
          }

          await passCookieToStorage(result);

          // Note: There is a race condition where forceGnssAuth may have been externally set to true
          //       in the middle of running this function, and we would be setting it back to false here.
          //       This should be fine, because if we just got a fresh cookie, we don't need
          //       to force getting a new one.
          forceGnssAuth = false;
        }
      } finally {
        busy = false;
      }
    }
  },
  interval: 15000,
};

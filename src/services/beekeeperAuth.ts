import { IService } from '../types';
import { getDeviceInfo } from './deviceInfo';
import { getAsync, getSensorDb } from 'sqlite';
import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { getConfig, setConfig } from 'sqlite/config';
import { readFileSync } from 'fs';
import fetch from 'node-fetch';

const BACKEND_COOKIE_KEY = 'connect.sid'; // Same as regular auth, we're replacing that cookie

export enum ApiHosts {
  HIVEMAPPER_API = 'https://hivemapper.com',
  // HIVEMAPPER_API = 'http://192.168.0.196:10000',
}
interface IApiOptions {
  headers?: Record<string, string>;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  endpoint: string;
  host?: ApiHosts;
  maxRetries?: number;
  retryDelay?: number;
  body?: any;
}

const MAX_RETRIES = 3;
const DELAY = 300; // ms

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const callApi = async <T>({
  endpoint,
  method,
  host = ApiHosts.HIVEMAPPER_API,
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
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      console.log(`FROM API sending request to: ${host}${endpoint}`, {
        host,
        attempt: attempt + 1,
        ...config,
        ...customConfig,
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
        const setCookie = response.headers.raw()['set-cookie'][0].split(';')[0];
        console.log('Cookie is set!');
        return setCookie as unknown as T;
      } else {
        const textResponse = await response.text();
        return textResponse as unknown as T;
      }
    } catch (error: any) {
      console.log(`FROM API attempt ${attempt + 1} failed:`, error);
      lastError = error;

      if (host === ApiHosts.HIVEMAPPER_API && error?.status === 403) {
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

const lastAuth = new Date(Date.now() - 6 * 60 * 1000);
const authenticateWithHivemapper = async (cookie: string) => {
  if (Date.now() - lastAuth.getTime() < 5 * 60 * 1000) {
    console.log('Beekeeper Auth - Skipping authentication with Hivemapper');
    return true;
  }

  const fetchRes = await fetch(
    'https://hivemapper.com:8443/companion/session',
    {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    },
  );
  if (fetchRes.status === 200) {
    console.log('Authenticated with Hivemapper');
    const fetchJson = await fetchRes.json();
    console.log('Username is', fetchJson?.username || 'unknown');
    lastAuth.setTime(Date.now());
    return true;
  }
  return false;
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
    console.log('Beekeeper - No gnss auth data found');
    return;
  }

  if (
    gnssAuth[0].buffer === null ||
    gnssAuth[0].buffer_hash === null ||
    gnssAuth[0].session_id === null ||
    gnssAuth[0].signature === null
  ) {
    console.log('Beekeeper - Missing gnss auth data fields');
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

export const beekeeperPluginEnabled = async () => {
  const pluginEnabled = await getAllPluginsForState(PluginState.ENABLED) || [];
  return pluginEnabled.includes('beekeeper-plugin');
};

let busy = false;
export const BeekeeperAuthService: IService = {
  execute: async () => {
    if (!busy) {
      try {
        if (!await beekeeperPluginEnabled()) {
          console.log('Beekeeper Auth - Beekeeper plugin not enabled');
          return;
        }

        const oldCookie = await getConfig(BACKEND_COOKIE_KEY);
        console.log('Old cookie is:', oldCookie);
        if (oldCookie && (await authenticateWithHivemapper(oldCookie))) {
          console.log(
            'Beekeeper Auth - Already authenticated with Hivemapper, cookie still works',
          );
          return;
        }

        const gnssAuthCredentials = await getGnssAuthCredentials();

        if (!gnssAuthCredentials) {
          console.log('Beekeeper Auth - No gnss auth credentials found');
          return;
        } else {
          console.log('Beekeeper Auth - Fetching device session token');

          let gnssAuthJson = {};
          try {
            gnssAuthJson = JSON.stringify(gnssAuthCredentials);
          } catch (error) {
            console.error('Beekeeper Auth - Error parsing gnssAuthCredentials');
            return;
          }

          const result: any = await callApi({
            endpoint: '/api/auth/gnss',
            method: 'POST',
            host: ApiHosts.HIVEMAPPER_API,
            body: gnssAuthJson,
          });

          if (!result || !result.includes || !result.includes('connect.sid')) {
            console.log(
              'Beekeeper Auth - Error fetching device session token',
              result,
            );
            return;
          }

          if (!(await authenticateWithHivemapper(result))) {
            console.log(
              'Beekeeper auth - Failed to authenticate with Hivemapper',
            );
            return;
          }

          await setConfig(BACKEND_COOKIE_KEY, result);
        }
      } finally {
        busy = false;
      }
    }
  },
  interval: 15000,
};

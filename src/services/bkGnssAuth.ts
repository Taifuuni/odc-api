import { IService } from '../types';
import fetch from 'node-fetch';
import {
  getAuthCookie,
  getLastFleetId,
  passCookieToStorage,
  passLastFleetIdToStorage,
  passUserInfoToStorage,
} from './getFrameKmsService';

import {
  isBKEnabledAndLteDevice,
  clearGnssAuth,
  extractCookieFromResponse,
} from 'util/gnssAuth';
import { callHmApi } from 'util/api';
import { isLTEHealthy } from 'util/lte';
import { getGnssAuthCredentials } from 'sqlite/gnss_auth';

const BK_PLUGIN_ADDRESS = 'http://127.0.0.1:8000';

let forceGnssAuth = true; // Should always get a new cookie on boot if beekeeper enabled
export const forceGnssLogin = async () => {
  forceGnssAuth = true;
};

export const getFleetId = async () => {
  const result = await fetch(`${BK_PLUGIN_ADDRESS}/info`, {
    method: 'GET',
  });
  if (!result.ok) {
    console.error('Error fetching fleetId:', result.statusText);
    return;
  }

  return result.json() as Promise<{ fleetId: string | null }>;
};

const MIN_TIME_BETWEEN_AUTH = 5 * 60 * 1000; // 5 minutes
const lastAuth = new Date(Date.now() - MIN_TIME_BETWEEN_AUTH - 1000); // Initialize to a time in the past to allow immediate auth on first run

const authenticateWithHivemapperAndStoreUserInfo = async (cookie: string) => {
  if (Date.now() - lastAuth.getTime() < MIN_TIME_BETWEEN_AUTH) {
    console.log('BK GNSS Auth - Skipping authentication with Hivemapper');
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
      'BK GNSS Auth - Error fetching session from Hivemapper:',
      fetchRes.statusText,
    );
    return false;
  }

  const fetchJson: any = await fetchRes.json();
  if (fetchJson?.loginProvider !== 'gnss') {
    console.log(
      'BK GNSS Auth - Invalid login provider:',
      fetchJson?.loginProvider,
    );
    return false;
  }

  console.log(
    'Authenticated with Hivemapper, username is',
    fetchJson?.username || 'unknown',
  );

  await passUserInfoToStorage(
    JSON.stringify({
      cookie,
      sessionResponse: fetchJson,
    }),
  );
  lastAuth.setTime(Date.now());
  return true;
};

let busy = false;

export const BkGnssAuthService: IService = {
  execute: async () => {
    if (!busy) {
      try {
        busy = true;
        if (!(await isLTEHealthy())) {
          console.log('BK GNSS Auth - LTE is not healthy');
          return;
        }

        const beekeeperEnabled = await isBKEnabledAndLteDevice();
        console.log('BK GNSS Auth - Beekeeper enabled:', beekeeperEnabled);
        if (!beekeeperEnabled) {
          console.log('BK GNSS Auth - Beekeeper plugin not enabled');
          return;
        }

        const fleetIdResponse = await getFleetId();
        if (fleetIdResponse && fleetIdResponse.fleetId === null) {
          console.log(
            'BK GNSS Auth - fleetId is null, clearing authentication',
          );
          await clearGnssAuth();
          return;
        }

        const lastFleetId = JSON.parse((await getLastFleetId()) || '{}');
        console.log(
          `BK GNSS Auth - FleetId response: ${fleetIdResponse?.fleetId}, last fleetId: ${lastFleetId?.fleetId}`,
        );
        if (
          fleetIdResponse &&
          fleetIdResponse.fleetId &&
          fleetIdResponse.fleetId !== lastFleetId.fleetId
        ) {
          console.log(
            `BK GNSS Auth - FleetId changed, ${lastFleetId?.fleetId} to ${fleetIdResponse.fleetId}, clearing credentials`,
          );
          await clearGnssAuth();
          await passLastFleetIdToStorage(JSON.stringify(fleetIdResponse));
        }

        const oldCookie = await getAuthCookie();
        if (forceGnssAuth) {
          console.log(
            'BK GNSS Auth - Forcing GNSS Auth by skipping old cookie check',
          );
        } else if (
          oldCookie &&
          (await authenticateWithHivemapperAndStoreUserInfo(oldCookie))
        ) {
          console.log(
            'BK GNSS Auth - Already authenticated with Hivemapper, cookie still works',
          );
          return;
        }

        const gnssAuthCredentials = await getGnssAuthCredentials();

        if (!gnssAuthCredentials) {
          console.log('BK GNSS Auth - No gnss auth credentials found');
          return;
        }

        if (!fleetIdResponse || !fleetIdResponse.fleetId) {
          console.log('BK GNSS Auth - No fleetId found');
          return;
        }
        console.log('BK GNSS Auth - Fetching device session token');

        let gnssAuthJson = '{}';

        try {
          gnssAuthJson = JSON.stringify({
            ...gnssAuthCredentials,
            deviceFleetHash: fleetIdResponse.fleetId,
          });
        } catch (error) {
          console.error('BK GNSS Auth - Error parsing gnssAuthCredentials');
          return;
        }

        const response: any = await callHmApi(
          '/auth/gnss',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: gnssAuthJson,
          },
          true,
        );

        if (!response.ok) {
          console.error(
            'BK GNSS Auth - Error on auth:',
            response.status,
            response.statusText,
          );
          return;
        }

        const cookie = extractCookieFromResponse(response);
        if (!cookie) {
          console.error('BK GNSS Auth - No cookie found in response');
          return;
        }

        if (!(await authenticateWithHivemapperAndStoreUserInfo(cookie))) {
          console.log('BK GNSS Auth - Failed to authenticate with Hivemapper');
          return;
        }

        console.log(
          'BK GNSS Auth - Successfully authenticated with Hivemapper, storing cookie',
        );
        await passCookieToStorage(cookie);

        // Note: There is a race condition where forceGnssAuth may have been externally set to true
        //       in the middle of running this function, and we would be setting it back to false here.
        //       This should be fine, because if we just got a fresh cookie, we don't need
        //       to force getting a new one.
        forceGnssAuth = false;
      } finally {
        busy = false;
      }
    }
  },
  interval: 15000,
};

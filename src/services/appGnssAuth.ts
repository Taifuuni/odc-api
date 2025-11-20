import { IService } from '../types';
import { isInternetHealthy, isLTEHealthy } from 'util/lte';
import { getAuthCookie, passCookieToStorage } from './getFrameKmsService';
import { callHmApi } from 'util/api';

import {
  isBKEnabledAndLteDevice,
  extractCookieFromResponse,
} from 'util/gnssAuth';
import { getGnssAuthCredentials } from 'sqlite/gnss_auth';

export const authenticateWithHivemapper = async (cookie: string) => {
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
      'App GNSS Auth - Error fetching session from Hivemapper:',
      fetchRes.statusText,
    );
    return false;
  }

  const fetchJson: any = await fetchRes.json();
  if (fetchJson?.loginProvider === 'gnss') {
    console.log(
      'App GNSS Auth - Invalid login provider:',
      fetchJson?.loginProvider,
    );
    return false;
  }

  console.log(
    'Authenticated with Hivemapper, username is',
    fetchJson?.username || 'unknown',
  );
  return true;
};

let busy = false;
export const LteGnssAuthService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    try {
      busy = true;

      if (!(await isInternetHealthy())) {
        console.log('App GNSS Auth - LTE is not healthy');
        return;
      }

      const beekeeperEnabled = await isBKEnabledAndLteDevice();
      if (beekeeperEnabled) {
        console.log(
          'App GNSS Auth - Skipping cookie check because Beekeeper is enabled',
        );
        return;
      }

      const gnssAuthCredentials = await getGnssAuthCredentials();
      if (!gnssAuthCredentials) {
        console.log('App GNSS Auth - No gnss auth credentials found');
        return;
      }
      console.log(
        'App GNSS Auth - Found gnss auth credentials, proceeding with authentication',
      );
      const gnssAuthJson = JSON.stringify(gnssAuthCredentials);

      console.log('App GNSS Auth - Attempting to register local cookie');
      const currentCookie = await getAuthCookie();
      if (currentCookie && (await authenticateWithHivemapper(currentCookie))) {
        console.log(
          "App GNSS Auth - Current cookie works, let's register it with Hivemapper",
        );
        const result = await callHmApi(
          '/companion/registerAppUserWithGnssKey',
          {
            method: 'POST',
            headers: {
              Cookie: currentCookie,
              'Content-Type': 'application/json',
            },
            body: gnssAuthJson,
          },
          true,
        );
        if (result.ok) {
          console.log(
            'App GNSS Auth - Successfully registered current cookie with Hivemapper',
          );
        } else {
          console.error(
            'App GNSS Auth - Failed to register current cookie with Hivemapper:',
            result.statusText,
          );
        }
        return; // Skip retrieving a new cookie since we already have a valid one
      }

      console.log('App GNSS Auth - Attempting to retrieve cookie from HM');

      const result = await callHmApi(
        '/auth/retrieveAppUserFromGnss',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: gnssAuthJson,
        },
        true,
      );

      console.log(
        'App GNSS Auth - Response from Hivemapper:',
        result.status,
        result.statusText,
      );

      if (!result.ok) {
        console.error(
          'App GNSS Auth - error on cookie retrieval:',
          result.status,
          result.statusText,
        );
        return;
      }

      console.log(
        'App GNSS Auth - Successfully authenticated with Hivemapper, storing cookie',
      );
      const cookie = extractCookieFromResponse(result);
      await passCookieToStorage(cookie);
    } finally {
      busy = false;
    }
  },
  interval: 5 * 60 * 1000,
};

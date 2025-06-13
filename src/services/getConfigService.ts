import fetch from 'node-fetch';
import { IService } from '../types';
import { BASE_URL, isLTEHealthy } from 'util/lte';
import { getAuthCookie } from './getFrameKmsService';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { EMMC_CONFIG_DIR } from 'config/bee';
import { Instrumentation } from 'util/instrumentation';
import { callHmApi } from 'util/api';

async function getDashcamConfig(cookie: string) {
  try {
    const response = await callHmApi('/companion/dashcamconfig/v2', {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    });
    if (!response.ok) {
      throw new Error(
        `getDashcamConfig status: ${response.status}, statusText: ${response.statusText}`,
      );
    }
    const responseJson: any = await response.json();
    return responseJson;
  } catch (e) {
    console.log('getDashcamConfig error', e);
    return undefined;
  }
}

export const GetConfigService: IService = {
  execute: async () => {
    try {
      if (!(await isLTEHealthy())) {
        return;
      }

      const cookie = await getAuthCookie();
      if (cookie === undefined) {
        console.log('LTE - Cookie not set');
        return;
      }

      const dashcamConfig = await getDashcamConfig(cookie);
      // if a valid readable JSON, store to a file
      if (dashcamConfig?.VERSION !== undefined) {
        console.log('Dashcam Config:', dashcamConfig);

        if (!existsSync(EMMC_CONFIG_DIR)) {
          mkdirSync(EMMC_CONFIG_DIR);
        }

        // try reading existing config first
        let needToUpdate = false;

        if (existsSync(path.join(EMMC_CONFIG_DIR, 'config.json'))) {
          try {
            const existingConfig = JSON.parse(
              readFileSync(path.join(EMMC_CONFIG_DIR, 'config.json'), 'utf8'),
            );
            if (
              existingConfig?.VERSION &&
              existingConfig.VERSION < dashcamConfig.VERSION
            ) {
              needToUpdate = true;
            }
          } catch (e) {
            console.log('Error reading existing config', e);
            needToUpdate = true;
          }
        } else {
          needToUpdate = true;
        }

        // rewrite only if needed
        if (needToUpdate) {
          writeFileSync(
            path.join(EMMC_CONFIG_DIR, 'config.json'),
            JSON.stringify(dashcamConfig, null, 2),
            'utf8',
          );

          Instrumentation.add({
            event: 'DashcamUpdatedConfig',
            message: JSON.stringify({
              version: dashcamConfig.VERSION,
            }),
          });

          // TODO: If the version of new config is higher then the current config, we can potentially restart services dependant on it here
          // restartService('sensor-fusion');
          // etc
        }
      }
    } catch (e: unknown) {
      console.log('GetConfigService error', e);
    }
  },
  interval: 600000, // re-check every 10 minutes
};

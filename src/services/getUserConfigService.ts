import { IService } from '../types';
import { isInternetHealthy } from 'util/lte';
import { getAuthCookie } from './getFrameKmsService';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { EMMC_CONFIG_DIR } from 'config/bee';
import { callHmApi } from 'util/api';
import { UserConfig, UserConfigUpdateListener } from 'types/userConfig';

const USER_CONFIG_JSON = 'user_config.json';

async function getUserConfig(cookie: string): Promise<UserConfig | undefined> {
  try {
    const response = await callHmApi('/companion/dashcamconfig/v2', {
      method: 'GET',
      headers: {
        Cookie: cookie,
      },
    });
    if (!response.ok) {
      throw new Error(
        `getUserConfig status: ${response.status}, statusText: ${response.statusText}`,
      );
    }
    const responseJson: any = await response.json();
    return responseJson?.userConfig;
  } catch (e) {
    console.log('getUserConfig error', e);
    return undefined;
  }
}

// list of functions to call when config is updated
const userConfigUpdateListeners: UserConfigUpdateListener[] = [];

const notifyUserConfigUpdateListeners = async (userConfig: UserConfig) => {
  for (const listener of userConfigUpdateListeners) {
    await listener(userConfig);
  }
};

export const registerUserConfigUpdateListeners = async (
  listeners: UserConfigUpdateListener[],
) => {
  userConfigUpdateListeners.push(...listeners);
};

export const bootstrapUserConfigUpdateListeners = async () => {
  const userConfigPath = path.join(EMMC_CONFIG_DIR, USER_CONFIG_JSON);
  if (existsSync(userConfigPath)) {
    try {
      const existingConfig = JSON.parse(readFileSync(userConfigPath, 'utf8'));
      await notifyUserConfigUpdateListeners(existingConfig);
    } catch (e) {
      console.log('Error reading existing user config', e);
    }
  } else {
    console.log('No existing user config found, skipping update listeners');
  }
};

export const saveUserConfig = async (userConfig: UserConfig) => {
  console.log('User Config:', userConfig);

  if (!existsSync(EMMC_CONFIG_DIR)) {
    mkdirSync(EMMC_CONFIG_DIR);
  }

  await notifyUserConfigUpdateListeners(userConfig);

  writeFileSync(
    path.join(EMMC_CONFIG_DIR, USER_CONFIG_JSON),
    JSON.stringify(userConfig, null, 2),
    'utf8',
  );
};

export const GetUserConfigService: IService = {
  execute: async () => {
    try {
      if (!(await isInternetHealthy())) {
        return;
      }

      const cookie = await getAuthCookie();
      if (!cookie) {
        console.log('LTE - Cookie not set');
        return;
      }

      const userConfig = await getUserConfig(cookie);
      if (!userConfig) {
        console.log('No user config received');
        return;
      }

      await saveUserConfig(userConfig);
    } catch (e: unknown) {
      console.log('GetUserConfigService error', e);
    }
  },
  interval: 3 * 60 * 1000, // re-check every 3 minutes
};

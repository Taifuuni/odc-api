import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { BEEKEEPER_PLUGIN } from 'config/bee';
import {
  passCookieToStorage,
  passLastFleetIdToStorage,
  passUserInfoToStorage,
} from 'services/getFrameKmsService';
import { Response } from 'node-fetch';
import { getConfig } from 'sqlite/config';
import { WAS_BK_AUTO_ENABLED_CONFIG_KEY } from './bkutils';
import { isWifiDevice } from './wifiModel';

export enum CookieSource {
  APP_USER = 'app_user',
  GNSS_USER = 'gnss_user',
}

export const isBKEnabled = async () => {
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

export const extractCookieFromResponse = (response: Response) => {
  const cookieHeader = response.headers.get('Set-Cookie');
  if (!cookieHeader) {
    console.error('GNSS Auth - No Set-Cookie header found in response');
    return '';
  }
  // Regex to match cookie name=value before the first ';'
  const match = cookieHeader.match(/^([^;]+)/);
  if (match) {
    return match[1].replace(/"/g, ''); // remove any quotes
  }
  return '';
};

export const getCookieSource = async (): Promise<CookieSource> => {
  const wasBKAutoEnabled =
    (await getConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY)) ?? false;
  const currentbkState = await isBKEnabled();

  console.log(
    `getCookieSource - wasBKAutoEnabled: ${wasBKAutoEnabled}, currentbkState: ${currentbkState}`,
  );

  // Once auto-enabled, always app_user — the user owns their wallet identity
  // regardless of whether they disable/re-enable BK
  if (wasBKAutoEnabled === true) {
    console.log('BK was auto-enabled, cookie source is APP_USER');
    return CookieSource.APP_USER;
  }

  // For WiFi-only dashcams manual BK enable in the app is
  // the user's consent action, so auth mode stays app_user
  if (currentbkState === true && (await isWifiDevice())) {
    console.log('BK running on WiFi device, cookie source is APP_USER');
    return CookieSource.APP_USER;
  }

  // BK running on an LTE device without cloud auto-enable = fleet device
  if (currentbkState === true) {
    console.log('BK is running, not auto-enabled, cookie source is GNSS_USER');
    return CookieSource.GNSS_USER;
  }

  // Default to app user
  console.log('BK is not running, cookie source is APP_USER');
  return CookieSource.APP_USER;
};

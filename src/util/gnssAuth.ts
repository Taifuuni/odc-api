import { isWifiDevice } from './wifiModel';
import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { BEEKEEPER_PLUGIN } from 'config/bee';
import {
  passCookieToStorage,
  passLastFleetIdToStorage,
  passUserInfoToStorage,
} from 'services/getFrameKmsService';
import { Response } from 'node-fetch';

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

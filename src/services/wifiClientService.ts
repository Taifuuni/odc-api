import { IService } from '../types';
import { getPrivateConfig } from 'sqlite/privateConfig';
import {
  killWifiClient,
  wifiClientHasInternet,
} from 'util/wifiClient/wifiClientStatusHelpers';
import { canSwitchtoWifiClient } from 'util/wifiClient/wifiClientStatusHelpers';
import { associatedWithAccessPoint } from 'util/wifiClient/wifiClientConnection';
import { wifiClientManager } from 'util/wifiClient/wifiClientClass';
import { isBKEnabledAndLteDevice } from 'util/gnssAuth';
import { WIFI_CLIENT_SETTINGS_KEY } from 'types/wifiClient';

export const WIFI_CLIENT_INTERFACE_NAME = 'wlp1s0f1';

let wifiClientHealthy = false;
export const isWifiClientHealthy = (): boolean => wifiClientHealthy;

const MAX_TIME_SINCE_LAST_SUCCESS = 60000; // 1 minute
const timeSinceLastSuccess = new Date(
  Date.now() - MAX_TIME_SINCE_LAST_SUCCESS - 1000,
); // Initialize to 1 minute ago

let busy = false;
export const WifiClientService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    try {
      busy = true;

      if (!(await canSwitchtoWifiClient())) {
        console.log('Cannot switch to WiFi client mode');
        if (await associatedWithAccessPoint()) {
          // In case LTE was just enabled
          console.log('Disabling WiFi client');
          await killWifiClient();
        }
        return;
      }

      if (await isBKEnabledAndLteDevice()) {
        console.log('Wifi client is not supported on BK-enabled devices');
        if (await associatedWithAccessPoint()) {
          // In case LTE was just enabled
          console.log('Disabling WiFi client');
          await killWifiClient();
        }
        return;
      }

      const wifiConfig = await getPrivateConfig(WIFI_CLIENT_SETTINGS_KEY);

      if (!wifiConfig || !wifiConfig.enabled) {
        console.log('WiFi client is not enabled');
        if (await associatedWithAccessPoint()) {
          // In case Wi-Fi was just disabled
          console.log('Disabling WiFi client');
          await killWifiClient();
        }
        return;
      }

      if (!wifiConfig.ssid) {
        console.log('WiFi client SSID is missing');
        if (await associatedWithAccessPoint()) {
          // In case Wi-Fi was just disabled
          console.log('Disabling WiFi client');
          await killWifiClient();
        }
        return;
      }

      const wifiClientHasInternetAccess = await wifiClientHasInternet();
      const isConnectedToRouter = wifiClientManager.isConnectedToRouter;
      wifiClientHealthy = wifiClientHasInternetAccess && isConnectedToRouter;
      console.log(
        'Wifi client has internet access:',
        wifiClientHasInternetAccess,
      );
      console.log('Wifi client is connected to router:', isConnectedToRouter);
      if (wifiClientHealthy) {
        console.log('WiFi client is healthy, no action needed');
        timeSinceLastSuccess.setDate(Date.now());
        return;
      }

      if (
        Date.now() - timeSinceLastSuccess.getTime() <
        MAX_TIME_SINCE_LAST_SUCCESS
      ) {
        console.log('WiFi client was recently successful, no action needed');
        return;
      }

      // Reset WiFi client if it is not healthy
      console.log('Resetting WiFi client');
      await wifiClientManager.resetWifiClient(
        wifiConfig.ssid,
        wifiConfig.password,
        wifiConfig.security,
        wifiConfig.freq,
      );
    } finally {
      busy = false;
    }
  },
  interval: 5000,
};

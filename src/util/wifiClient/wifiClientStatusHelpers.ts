import fetch from 'node-fetch';
import { WIFI_CLIENT_INTERFACE_NAME } from 'services/wifiClientService';
import { WIFI_CLIENT_SETTINGS_KEY } from 'types/wifiClient';
import { getPrivateConfig } from 'sqlite/privateConfig';
import { promiseWithTimeout } from 'util/index';
import { promiseExec } from 'util/common';
import { isWifiDevice } from 'util/wifiModel';
import { getLTEServiceStatus, getUploadMode } from 'util/lte';
import { FrameKmUploadMode } from 'types/motionModel';

export const wifiClientEnabled = async () => {
  const wifiConfig = await getPrivateConfig(WIFI_CLIENT_SETTINGS_KEY);
  return !!(wifiConfig && wifiConfig.enabled);
};

export const canSwitchtoWifiClient = async (): Promise<boolean> => {
  const uploadMode = await getUploadMode();
  if (uploadMode !== FrameKmUploadMode.WIFI) {
    console.log('Upload mode is not set to WiFi client');
    return false; // Cannot use WiFi client mode
  }

  if (await isWifiDevice()) {
    console.log('This is a Wi-Fi only device');
    return true; // Can switch to WiFi client mode
  }

  return true;
};

export const wifiClientHasInternet = async (): Promise<boolean> => {
  try {
    await promiseWithTimeout(
      promiseExec(`ping -I ${WIFI_CLIENT_INTERFACE_NAME} -c 1 8.8.8.8`),
      10000,
    );
  } catch (error) {
    console.error('WiFi client ping is not healthy:', error);
  }

  try {
    await promiseWithTimeout(
      fetch('https://hivemapper.com', {
        method: 'GET',
      }),
      15000,
    );
  } catch (error) {
    //Try if time sync is the issue
    await promiseExec(`systemctl restart systemd-timesyncd.service`);
    console.error('WiFi client fetch is not healthy:', error);
    return false;
  }

  return true;
};

export const killWifiClient = async (): Promise<void> => {
  try {
    await promiseExec(`killall wpa_cli || true`);
    await promiseExec(`killall udhcpc || true`);
    await promiseExec(`ip addr flush dev ${WIFI_CLIENT_INTERFACE_NAME}`);
    // await promiseExec(`iw dev ${WIFI_INTERFACE_NAME} disconnect || true`);
    console.log('WiFi client killed successfully');
  } catch (error) {
    console.error('Error killing WiFi client:', error);
  }
};

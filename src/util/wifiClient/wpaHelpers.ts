import { WifiClientSecurity } from 'types/wifiClient';
import { writeFile } from 'fs/promises';
import { WIFI_CLIENT_INTERFACE_NAME } from 'services/wifiClientService';
import { promiseExec } from 'util/common';

export const wpaCliStatus = async (): Promise<Record<string, string>> => {
  try {
    const { stdout: wpaStatus } = await promiseExec(
      `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} status`,
    );

    const statusJson: Record<string, string> = {};

    wpaStatus.split('\n').forEach(line => {
      const [key, ...rest] = line.split('=');
      if (key && rest.length) {
        statusJson[key] = rest.join('=').trim();
      }
    });

    console.log('Parsed wpa_cli status:', statusJson);
    return statusJson;
  } catch (e) {
    console.log('Error in wpaCliStatus', e);
    return {};
  }
};

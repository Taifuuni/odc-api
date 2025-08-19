import { WifiClientSecurity } from 'types/wifiClient';
import { writeFile } from 'fs/promises';
import { WIFI_INTERFACE_NAME } from 'services/wifiClientService';
import { promiseExec } from 'util/common';

export const createTemporaryWpaSupplicantConfig = async (
  ssid: string,
  password: string,
  security: WifiClientSecurity,
  freq: number,
): Promise<string> => {
  const passwordField =
    security === WifiClientSecurity.WPA2
      ? `psk="${password}"`
      : 'key_mgmt=NONE';
  const configContent = `ctrl_interface=DIR=/var/run/wpa_supplicant 
update_config=1

network={
    ssid="${ssid}"
    ${passwordField}
    freq_list=${freq}
}`;

  const configPath = '/tmp/wpa_supplicant.conf';
  await writeFile(configPath, configContent, { encoding: 'utf-8' });
  return configPath;
};

export const wpaCliStatus = async (): Promise<Record<string, string>> => {
  try {
    const { stdout: wpaStatus } = await promiseExec(
      `wpa_cli -i ${WIFI_INTERFACE_NAME} status`,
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

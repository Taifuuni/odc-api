import {
  isWifiClientHealthy,
  WIFI_CLIENT_INTERFACE_NAME,
} from 'services/wifiClientService';
import { WifiClientInfo, WifiClientStatus } from 'types/wifiClient';
import { promiseExec } from 'util/common';
import { wpaCliStatus } from './wpaHelpers';

export const getWifiClientConnectionInfo = async () => {
  const results: WifiClientInfo = {
    associatedWithAccessPoint: false,
    ssid: '',
    rxBytes: 0,
    txBytes: 0,
    signalStrength: 0,
  };
  try {
    const { stdout } = await promiseExec(
      `iw dev ${WIFI_CLIENT_INTERFACE_NAME} link`,
    );
    if (stdout.includes('Connected to')) {
      results.associatedWithAccessPoint = true;
    } else {
      results.associatedWithAccessPoint = false;
      return results; // No need to parse further if not connected
    }

    const ssidMatch = stdout.match(/SSID: (.+)/);
    if (ssidMatch) {
      results.ssid = ssidMatch[1];
    }

    const rxMatch = stdout.match(/RX: (\d+) bytes/);
    if (rxMatch) {
      results.rxBytes = parseInt(rxMatch[1], 10);
    }

    const txMatch = stdout.match(/TX: (\d+) bytes/);
    if (txMatch) {
      results.txBytes = parseInt(txMatch[1], 10);
    }

    const signalMatch = stdout.match(/signal: (-?\d+) dBm/);
    if (signalMatch) {
      results.signalStrength = parseInt(signalMatch[1], 10);
    }
  } catch (error) {
    console.error('Error getting WiFi client info:', error);
  }
  return results;
};

export const associatedWithAccessPoint = async (): Promise<boolean> => {
  try {
    await promiseExec(
      `iw dev ${WIFI_CLIENT_INTERFACE_NAME} link | grep -q 'Connected to'`,
    );
    return true;
  } catch (error) {
    return false;
  }
};

export const getWifiClientStatus = async (): Promise<WifiClientStatus> => {
  const ipAddress = await getIpAddress();
  const ipAcquired = !!ipAddress;
  return {
    connected: isWifiClientHealthy(),
    wifiInterfaceUp: await wifiInterfaceIsUp(),
    wifiClientInfo: await getWifiClientConnectionInfo(),
    obtainedIPAddress: ipAcquired,
    wpaCliStatus: await wpaCliStatus(),
  };
};

const wifiInterfaceIsUp = async (): Promise<boolean> => {
  try {
    const { stdout } = await promiseExec(
      `ip link show ${WIFI_CLIENT_INTERFACE_NAME}`,
    );
    return stdout.includes('state UP');
  } catch (error) {
    console.error('Error checking Wi-Fi interface status:', error);
    return false;
  }
};

const getIpAddress = async (): Promise<string> => {
  try {
    const { stdout } = await promiseExec(
      `ip addr show ${WIFI_CLIENT_INTERFACE_NAME}`,
    );
    const match = stdout.match(/inet (\d+\.\d+\.\d+\.\d+)/);
    if (match) {
      return match[1];
    }
    return '';
  } catch (error) {
    console.error('Error getting IP address:', error);
    return '';
  }
};

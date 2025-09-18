import { WIFI_CLIENT_INTERFACE_NAME } from 'services/wifiClientService';
import { NetworkScanInfo, WifiClientSecurity } from 'types/wifiClient';
import { promiseExec } from 'util/common';

export const checkCompatibility = (
  ssid: string,
  password: string,
  security: WifiClientSecurity,
  freq: number,
): boolean => {
  // Check if the Wi-Fi client supports the given frequency
  if (freq < 2000 || freq > 3000) {
    throw new Error('Frequency must be between 2000 and 3000 MHz');
  }
  if (
    security !== WifiClientSecurity.WPA2 &&
    security !== WifiClientSecurity.Open
  ) {
    throw new Error('Security must be either WPA2 or Open');
  }

  if (security === WifiClientSecurity.WPA2) {
    if (!password || password.length < 8 || password.length > 63) {
      throw new Error('WPA2 password must be between 8 and 63 characters');
    }
  }
  return true;
};

const parseIwScan = (output: string): NetworkScanInfo[] => {
  const lines = output.split('\n');
  const networks: NetworkScanInfo[] = [];
  let current: NetworkScanInfo | null = null;

  for (let line of lines) {
    line = line.trim();
    const bssidMatch = line.match(/BSS ([a-f0-9:]+)/);
    if (bssidMatch) {
      // If we find a new BSS, save the previous one
      if (current) {
        networks.push(current);
      }
      current = {
        bssid: bssidMatch[1],
        ssid: '',
        signalStrength: 0,
        security: WifiClientSecurity.Open, // Default to Open
        freq: 0,
      };
    } else if (!current) {
      continue; // Skip until we find a BSS
    }

    const ssidMatch = line.match(/SSID: (.+)/);
    if (ssidMatch) {
      current.ssid = ssidMatch[1];
    }

    const signalMatch = line.match(/signal: (-?[0-9.]+) dBm/);
    if (signalMatch) {
      current.signalStrength = parseFloat(signalMatch[1]);
    }

    const authSuitesMatch = line.match(/Authentication suites: ([a-zA-z]+)/);
    if (authSuitesMatch) {
      // For simplicity, we assume WPA2 if any authentication suite is listed
      current.security = WifiClientSecurity.WPA2;
    }

    const freqMatch = line.match(/freq: (\d+)/);
    const freqMHz = freqMatch ? parseInt(freqMatch[1], 10) : 0;
    if (freqMatch) {
      current.freq = freqMHz;
    }
  }

  // Push the last network
  if (current) {
    networks.push(current);
  }

  return networks.filter(
    network => network.freq >= 2000 && network.freq <= 3000,
  );
};

export const scanForWifiNetworks = async (): Promise<NetworkScanInfo[]> => {
  console.log('Scanning for Wi-Fi networks...');
  let networks: NetworkScanInfo[] = [];

  // We only scan 2.4GHz networks as our bee only supports 2.4GHz Wi-Fi
  const freq2gMHz = [
    2412, 2417, 2422, 2427, 2432, 2437, 2442, 2447, 2452, 2457, 2462, 2467,
    2472, 2484,
  ];

  const freqStr = freq2gMHz.join(' '); // convert to space-separated string

  try {
    const { stdout } = await promiseExec(
      `iw dev ${WIFI_CLIENT_INTERFACE_NAME} scan freq ${freqStr}`,
    );
    networks = parseIwScan(stdout);
    console.log(
      'Wi-Fi networks scanned successfully:',
      JSON.stringify(networks),
    );
  } catch (error) {
    console.error('Error scanning for Wi-Fi networks:', error);
    return [];
  }

  return networks;
};

export enum WifiClientSecurity {
  WPA2 = 'WPA2',
  Open = 'Open',
}

export interface WifiClientStatus {
  connected: boolean;
  wifiInterfaceUp: boolean;
  wifiClientInfo: Record<string, any>;
  obtainedIPAddress: boolean;
  wpaCliStatus: Record<string, string>;
}

export interface WifiClientInfo {
  associatedWithAccessPoint: boolean;
  ssid: string;
  rxBytes: number;
  txBytes: number;
  signalStrength: number;
}

export interface NetworkScanInfo {
  bssid: string;
  ssid: string;
  signalStrength: number;
  security: WifiClientSecurity;
  freq: number;
}

export const WIFI_CLIENT_SETTINGS_KEY = 'wifiClientSettings';

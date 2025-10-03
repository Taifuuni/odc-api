import { WifiClientSecurity } from 'types/wifiClient';
import {
  killWifiClient,
  wifiClientHasInternet,
} from './wifiClientStatusHelpers';
import { wpaCliStatus } from './wpaHelpers';
import { promiseWithTimeoutV2 } from 'util/index';
import { promiseExec } from 'util/common';
import { WIFI_CLIENT_SETTINGS_KEY } from 'types/wifiClient';
import { WIFI_CLIENT_INTERFACE_NAME } from 'services/wifiClientService';
import { getWifiClientConnectionInfo } from './wifiClientConnection';
import { Instrumentation } from 'util/instrumentation';
import * as fs from 'fs';
import { getPrivateConfig } from 'sqlite/privateConfig';
import { TextDecoder } from 'util';

function isValidIPv4(ip: string) {
  return /^(25[0-5]|2[0-4]\d|1?\d{1,2})(\.(25[0-5]|2[0-4]\d|1?\d{1,2})){3}$/.test(
    ip,
  );
}

const decodeEscapedUtf8 = (str: string) => {
  const bytes = str.replace(/\\x([0-9A-Fa-f]{2})/g, (_: any, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  return new TextDecoder().decode(
    new Uint8Array([...bytes].map(c => c.charCodeAt(0))),
  );
};

class WifiClientManager {
  private static instance: WifiClientManager;
  private resetInProgress = false;
  private static isConnectedToRouter = false;

  private constructor() {}

  public static getInstance(): WifiClientManager {
    if (!WifiClientManager.instance) {
      WifiClientManager.instance = new WifiClientManager();
    }
    return WifiClientManager.instance;
  }

  public get isConnectedToRouter(): boolean {
    return WifiClientManager.isConnectedToRouter;
  }

  public set isConnectedToRouter(value: boolean) {
    WifiClientManager.isConnectedToRouter = value;
  }

  public async resetWifiClient(
    ssid: string,
    password: string,
    security: WifiClientSecurity,
    freq: number,
    forceReset = false,
  ): Promise<void> {
    const wifiConfig = await getPrivateConfig(WIFI_CLIENT_SETTINGS_KEY);
    if (ssid !== wifiConfig.ssid || freq !== wifiConfig.freq) {
      console.log('DB wifi settings do not match');
      return;
    }
    console.log(
      'From reset wifi client, forcereset',
      forceReset,
      'reset in progress',
      this.resetInProgress,
    );
    if (this.resetInProgress && !forceReset) {
      console.warn(`⚠️ resetWifiClient is already running, skipping...`);
      return;
    }

    this.resetInProgress = true;
    try {
      await killWifiClient();
      wifiClientManager.isConnectedToRouter = false;

      try {
        await promiseExec(`wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} ping`);
      } catch (e) {
        console.log('wpa_cli ping failed, restarting wpa_supplicant');
        await promiseExec(`systemctl restart wpa_supplicant`);
      }

      console.log(`🚀 Connecting to ${security} WiFi SSID: ${ssid}`);

      try {
        await promiseExec(
          `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} remove_network all`,
        );
        await promiseExec(
          `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} reconfigure`,
        );
        const { stdout } = await promiseExec(
          `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} add_network`,
        );
        const network_id = stdout.trim();
        const ssidfixed = decodeEscapedUtf8(ssid);
        console.log('SSID fixed:', ssidfixed);
        await promiseExec(
          `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} set_network ${network_id} ssid "\\\"${ssidfixed}\\\""`,
        );
        if (security === WifiClientSecurity.WPA2) {
          await promiseExec(
            `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} set_network ${network_id} psk '"${password}"'`,
          );
        }
        await promiseExec(
          `wpa_cli -i ${WIFI_CLIENT_INTERFACE_NAME} select_network ${network_id}`,
        );
      } catch (error) {
        console.error('Error running wpa_cli:', error);
        throw new Error('❌ Failed to run wpa_cli');
      }

      const timeoutMs = 8000;
      const pollIntervalMs = 300;
      let associated = false;
      for (let elapsed = 0; elapsed < timeoutMs; elapsed += pollIntervalMs) {
        const info = await getWifiClientConnectionInfo();
        if (info.associatedWithAccessPoint) {
          associated = true;
          console.log(`✅ Associated with WiFi SSID: ${ssid}`);
          break;
        }
        await new Promise(r => setTimeout(r, pollIntervalMs));
      }

      if (!associated) {
        throw new Error(`❌ Failed to associate with SSID: ${ssid}`);
      }

      const wpaStatus = await wpaCliStatus();
      if (wpaStatus?.wpa_state === 'COMPLETED') {
        wifiClientManager.isConnectedToRouter = true;
      } else if (wpaStatus?.wpa_state === '4WAY_HANDSHAKE') {
        throw new Error(`❌ WPA 4-Way Handshake failed for SSID: ${ssid}`);
      } else if (wpaStatus?.wpa_state === 'DISCONNECTED') {
        throw new Error(`❌ Disconnected from SSID: ${ssid}`);
      } else if (wpaStatus?.wpa_state !== 'COMPLETED') {
        console.warn(`⚠️ Unexpected WPA state: ${wpaStatus?.wpa_state}`);
      }

      const gatewayIps: string[] = [];
      const dhcpResult = await promiseWithTimeoutV2(
        promiseExec(`udhcpc -q -n -i ${WIFI_CLIENT_INTERFACE_NAME}`),
        15000,
        '❌ DHCP timeout',
      );

      const dnsMatches = [
        ...(dhcpResult.stdout || '').matchAll(/Adding DNS\s+([0-9.]+)/gi),
      ];
      for (const m of dnsMatches) {
        const ip = m[1];
        if (isValidIPv4(ip)) gatewayIps.push(ip);
      }

      console.log(`DHCP result: ${dhcpResult.stdout}`);

      try {
        const { stdout: routeOut } = await promiseExec(
          `ip route show default dev ${WIFI_CLIENT_INTERFACE_NAME}`,
        );
        const match = routeOut.match(/default via ([0-9.]+)/);
        if (match) {
          if (isValidIPv4(match[1])) gatewayIps.push(match[1]);
        }
        console.log('Ip route show default dev', routeOut);
      } catch {
        console.warn('❌ Failed to gateway IP from route');
      }

      const defaultGatewayIp = '192.168.0.1';
      if (isValidIPv4(defaultGatewayIp)) gatewayIps.push(defaultGatewayIp);

      if (gatewayIps.length === 0) {
        throw new Error(
          'No candidate gateway IPs found (from DNS/route/fallback).',
        );
      }

      for (const ip of gatewayIps) {
        try {
          console.log(
            `➡️ Trying default route via ${ip} on ${WIFI_CLIENT_INTERFACE_NAME} ...`,
          );
          await promiseExec(
            `ip route replace default via ${ip} dev ${WIFI_CLIENT_INTERFACE_NAME}`,
          );
          await new Promise(res => setTimeout(res, 500));
          const healthy = await wifiClientHasInternet();
          if (healthy) {
            console.log(`✅ Default route added via ${ip}`);
            break;
          } else {
            console.warn(
              `⚠️ Health check failed via ${ip}, trying next candidate...`,
            );
          }
        } catch (err) {
          console.warn(
            `❌ Failed to set route via ${ip}: ${(err as Error)?.message || err}`,
          );
        }
      }

      await promiseExec(
        `iw dev ${WIFI_CLIENT_INTERFACE_NAME} set power_save off`,
      );
      console.log('📶 WiFi power save disabled');

      this.resetInProgress = false;
    } catch (error) {
      console.error('❌ Error resetting WiFi client:', error);

      let message = 'Unknown error';
      let stdout = '';
      let stderr = '';
      let code = null;

      if (error instanceof Error) {
        message = error.message;
        const errWithOutput = error as Error & {
          stdout?: string;
          stderr?: string;
          code?: number;
        };
        if (errWithOutput.stdout) stdout = errWithOutput.stdout;
        if (errWithOutput.stderr) stderr = errWithOutput.stderr;
        if (errWithOutput.code !== undefined) code = errWithOutput.code;
      }

      Instrumentation.add({
        event: 'DashcamWifiClientResetError',
        message: JSON.stringify({
          error: message,
          code,
          stdout,
          stderr,
          timestamp: new Date().toISOString(),
        }),
      });
      this.resetInProgress = false;
    }
  }
}

export const wifiClientManager = WifiClientManager.getInstance();

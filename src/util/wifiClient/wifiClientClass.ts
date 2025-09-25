import { WifiClientSecurity } from 'types/wifiClient';
import { killWifiClient } from './wifiClientStatusHelpers';
import { createTemporaryWpaSupplicantConfig, wpaCliStatus } from './wpaHelpers';
import { promiseWithTimeoutV2 } from 'util/index';
import { promiseExec } from 'util/common';
import {
  WIFI_CLIENT_SETTINGS_KEY,
  WIFI_INTERFACE_NAME,
} from 'services/wifiClientService';
import { getWifiClientConnectionInfo } from './wifiClientConnection';
import { Instrumentation } from 'util/instrumentation';
import * as fs from 'fs';
import { getPrivateConfig } from 'sqlite/privateConfig';

class WifiClientManager {
  private static instance: WifiClientManager;
  private resetInProgress = false;

  private constructor() {}

  public static getInstance(): WifiClientManager {
    if (!WifiClientManager.instance) {
      WifiClientManager.instance = new WifiClientManager();
    }
    return WifiClientManager.instance;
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

      const configPath = await createTemporaryWpaSupplicantConfig(
        ssid,
        password,
        security,
        freq,
      );

      console.log(`🚀 Connecting to ${security} WiFi SSID: ${ssid}`);
      await promiseWithTimeoutV2(
        promiseExec(
          `wpa_supplicant -B -i ${WIFI_INTERFACE_NAME} -c ${configPath}`,
        ),
        3000,
        'wpa_supplicant launch timed out',
      );

      const controlSocketPath = `/run/wpa_supplicant/${WIFI_INTERFACE_NAME}`;
      let socketReady = false;
      for (let i = 0; i < 20; i++) {
        socketReady = await fs.promises
          .access(controlSocketPath)
          .then(() => true)
          .catch(() => false);
        if (socketReady) break;
        await new Promise(r => setTimeout(r, 100));
      }

      if (!socketReady) {
        throw new Error(
          `❌ wpa_supplicant control socket not created at ${controlSocketPath}`,
        );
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
      if (wpaStatus?.wpa_state === '4WAY_HANDSHAKE') {
        throw new Error(`❌ WPA 4-Way Handshake failed for SSID: ${ssid}`);
      } else if (wpaStatus?.wpa_state === 'DISCONNECTED') {
        throw new Error(`❌ Disconnected from SSID: ${ssid}`);
      } else if (wpaStatus?.wpa_state !== 'COMPLETED') {
        console.warn(`⚠️ Unexpected WPA state: ${wpaStatus?.wpa_state}`);
      }

      const dhcpResult = await promiseWithTimeoutV2(
        promiseExec(`udhcpc -q -n -i ${WIFI_INTERFACE_NAME}`),
        15000,
        '❌ DHCP timeout',
      );

      let gatewayIp =
        dhcpResult.stdout.match(/Adding DNS ([0-9.]+)/)?.[1] || null;

      if (!gatewayIp) {
        const routeResult = await promiseExec(
          `ip route show default dev ${WIFI_INTERFACE_NAME}`,
        );
        gatewayIp =
          routeResult.stdout.match(/default via ([0-9.]+)/)?.[1] || null;
      }

      if (!gatewayIp) {
        throw new Error(
          '❌ Could not determine gateway IP from DHCP or route table',
        );
      }

      await promiseExec(
        `ip route replace default via ${gatewayIp} dev ${WIFI_INTERFACE_NAME}`,
      );
      console.log(`✅ Default route added via ${gatewayIp}`);

      await promiseExec(`iw dev ${WIFI_INTERFACE_NAME} set power_save off`);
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

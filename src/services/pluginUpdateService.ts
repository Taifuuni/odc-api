import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { getAgent, isInternetHealthy } from 'util/lte';
import { IService } from '../types';
import { createHash } from 'crypto';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import {
  updatablePlugins,
  PluginConfig,
  isUserPluginEnabled,
} from './pluginService';
import { Instrumentation } from 'util/instrumentation';
import { promiseExec } from 'util/common';
import { getConfig } from 'sqlite/config';
import { PLUGIN_DEV_MODE_KEY } from 'routes/plugin';
import { UserConfig, UserConfigUpdateListener } from 'types/userConfig';

export const PLUGIN_CHECK_URL = 'https://beemaps.com/api/plugins';

interface PluginUpdateInfo {
  url: string;
  hash: string;
}

const targetHerePlugin: { version: number; url: string; hash: string } = {
  version: 0,
  url: '',
  hash: '',
};

const getPathsForPlugin = (plugin: PluginConfig) => {
  const pluginName = plugin.name;
  const pluginExecutableName = plugin.executable;
  const pluginServiceName = plugin.service;
  const pluginCheckUrl = `${PLUGIN_CHECK_URL}/${pluginName}`;
  const pluginExecutableDirectory = path.join('/data/plugins/', pluginName);
  const pluginExecutablePath = path.join(
    pluginExecutableDirectory,
    pluginExecutableName,
  );
  const pluginTempPath = path.join('/tmp', pluginExecutableName);
  return {
    pluginName,
    pluginExecutableName,
    pluginServiceName,
    pluginCheckUrl,
    pluginExecutableDirectory,
    pluginExecutablePath,
    pluginTempPath,
  };
};

const getHash = async (filePath: string): Promise<string> => {
  const hash = createHash('sha256');

  if (!fs.existsSync(filePath)) {
    console.log(
      `File does not exist at path: ${filePath}. Returning empty hash.`,
    );
    return hash.digest('hex');
  }
  const fileBuffer = await fs.promises.readFile(filePath);
  hash.update(fileBuffer);
  return hash.digest('hex');
};

export const isUpdatablePluginEnabled = async (pluginName: string) => {
  const pluginEnabled =
    (await getAllPluginsForState(PluginState.ENABLED)) || [];
  return pluginEnabled.includes(pluginName);
};

let busy = false;

// 1. Check PLUGIN_CHECK_URL for the plugin download URL and SHA256 hash
// 2. If the hash does not match the current plugin executable, download the new plugin
// 3. Verify the downloaded file's SHA256 hash matches the expected hash
// 4. Move the downloaded file to the plugin executable path
// 5. Set executable permissions on the plugin executable file
// 6. Restart the plugin service using systemctl
export const PluginUpdateService: IService = {
  execute: async () => {
    if (busy) {
      return;
    }
    busy = true;

    try {
      if (updatablePlugins.length === 0) {
        console.log(
          'No updatable plugins found, skipping external update service',
        );
        return;
      }

      // TODO: Handle multiple updatable plugins
      const plugin = updatablePlugins[0];
      const {
        pluginName,
        pluginServiceName,
        pluginCheckUrl,
        pluginExecutableDirectory,
        pluginExecutablePath,
        pluginTempPath,
      } = getPathsForPlugin(plugin);

      if (!(await isInternetHealthy())) {
        console.log(
          'LTE is not healthy, skipping external update service execution',
        );
        return;
      }

      if (!(await isUpdatablePluginEnabled(pluginName))) {
        console.log(
          'External plugin is not enabled, skipping external service execution',
        );
        return;
      }

      console.log(
        'External plugin is enabled, checking external plugin updates',
      );

      try {
        await fs.promises.mkdir(pluginExecutableDirectory, {
          recursive: true,
        });
      } catch (error) {
        console.error('Failed to create external plugin directory:', error);
        return;
      }

      const isDevValue = await getConfig(PLUGIN_DEV_MODE_KEY, true);
      const isDev = isDevValue === 'true' || isDevValue === true;
      console.log('isDev:', isDev);

      const pluginUpdateInfoResponse = await fetch(
        `${pluginCheckUrl}${isDev ? '' : '-prod'}`,
        {
          agent: getAgent(),
        },
      );
      if (!pluginUpdateInfoResponse.ok) {
        console.error(
          'Failed to fetch external plugin update information:',
          pluginUpdateInfoResponse.statusText,
        );
        return;
      }

      const pluginUpdateInfo: PluginUpdateInfo =
        (await pluginUpdateInfoResponse.json()) as PluginUpdateInfo;

      if (!pluginUpdateInfo.url) {
        console.error(
          'No update URL found in external plugin update information',
        );
        return;
      }

      if (!pluginUpdateInfo.hash) {
        console.error(
          'No SHA256 hash found in external plugin update information',
        );
        return;
      }

      if (targetHerePlugin.hash) {
        console.log(`Using targetHerePlugin hash: ${targetHerePlugin.hash}`);
        pluginUpdateInfo.hash = targetHerePlugin.hash;
      }
      if (targetHerePlugin.url) {
        console.log(`Using targetHerePlugin URL: ${targetHerePlugin.url}`);
        pluginUpdateInfo.url = targetHerePlugin.url;
      }

      const previousChecksum = await getHash(pluginExecutablePath);
      console.log('Current external plugin SHA256 checksum:', previousChecksum);
      if (previousChecksum === pluginUpdateInfo.hash) {
        console.log('External plugin is already up to date, no update needed');
        return;
      }

      console.log(
        'Downloading external plugin update from:',
        pluginUpdateInfo.url,
      );
      const pluginDownloadResponse = await fetch(pluginUpdateInfo.url, {
        agent: getAgent(),
      });

      if (!pluginDownloadResponse.ok) {
        console.error(
          'Failed to download external plugin update:',
          pluginDownloadResponse.statusText,
        );
        return;
      }

      if (!pluginDownloadResponse.body) {
        console.error(
          'No response body found in external plugin update download',
        );
        return;
      }

      const fileStream = fs.createWriteStream(pluginTempPath);
      pluginDownloadResponse.body.pipe(fileStream);

      await new Promise<void>((resolve, reject) => {
        fileStream.on('finish', () => {
          console.log('External plugin update downloaded to temporary path');
          resolve();
        });
        fileStream.on('error', err => {
          console.error(
            'Error writing external plugin update to temporary file:',
            err,
          );
          reject(err);
        });
      });

      // check sha256 checksum of the downloaded file
      const downloadedFileChecksum = await getHash(pluginTempPath);
      console.log(
        'Calculated SHA256 checksum of downloaded external plugin:',
        downloadedFileChecksum,
      );
      if (downloadedFileChecksum !== pluginUpdateInfo.hash) {
        console.error(
          'SHA256 checksum mismatch for external plugin update. Expected:',
          pluginUpdateInfo.hash,
          'but got:',
          downloadedFileChecksum,
        );
        return;
      }

      try {
        await promiseExec(`systemctl stop ${pluginServiceName}`);
      } catch (error) {
        console.error(
          'Failed to stop external plugin service before update:',
          error,
        );
        return;
      }

      // Delete the old file (necessary if it's a symlink)
      if (fs.existsSync(pluginExecutablePath)) {
        await fs.promises.unlink(pluginExecutablePath);
      }

      // move the temporary file to the final destination
      await fs.promises.copyFile(pluginTempPath, pluginExecutablePath);
      console.log(
        'External plugin updated successfully to plugin executable path',
      );

      // set executable permissions
      try {
        fs.chmodSync(pluginExecutablePath, 0o755);
        console.log('External plugin executable permissions set successfully');
      } catch (error) {
        console.error(
          'Failed to set external plugin executable permissions:',
          error,
        );
        return;
      }

      await Instrumentation.add({
        event: 'DashcamPluginUpdateSuccess',
        message: JSON.stringify({
          pluginName,
          previousChecksum,
          newChecksum: downloadedFileChecksum,
        }),
      });

      // systemctl restart
      try {
        await promiseExec(`systemctl restart ${pluginServiceName}`);
        console.log('External plugin service restarted successfully');
      } catch (error) {
        console.error('Failed to restart external plugin service:', error);
      }
    } finally {
      busy = false;
    }
  },
  interval: 60000,
};

// listens for user config changes
export const pluginUpdateServiceOnUserConfigUpdated: UserConfigUpdateListener =
  async (userConfig: UserConfig) => {
    try {
      console.log('pluginUpdateServiceOnUserConfigUpdated reached');
      if (userConfig?.targetHerePlugin) {
        targetHerePlugin.version = userConfig.targetHerePlugin.version || 0;
        targetHerePlugin.url = userConfig.targetHerePlugin.url || '';
        targetHerePlugin.hash = userConfig.targetHerePlugin.hash || '';
        console.log('Target Here Plugin updated:', targetHerePlugin);
      }
    } catch (e) {
      console.log('Error in pluginUpdateServiceOnUserConfigUpdated', e);
    }
  };

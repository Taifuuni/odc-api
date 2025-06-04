import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { getAgent, isLTEHealthy, promiseExec } from 'util/lte';
import { IService } from '../types';
import { createHash } from 'crypto';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import { updatablePlugins, PluginConfig } from './pluginService';

const getPathsForPlugin = (plugin: PluginConfig) => {
  const pluginName = plugin.name;
  const pluginExecutableName = plugin.executable;
  const pluginServiceName = plugin.service;
  const pluginExecutableBucketURL = `https://${plugin.name}.s3.us-west-2.amazonaws.com/${pluginExecutableName}`;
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
    pluginExecutableBucketURL,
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

export const PluginUpdateService: IService = {
  execute: async () => {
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
      pluginExecutableBucketURL,
      pluginExecutableDirectory,
      pluginExecutablePath,
      pluginTempPath,
    } = getPathsForPlugin(plugin);

    if (!(await isLTEHealthy())) {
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

    console.log('External plugin is enabled, checking external plugin updates');

    try {
      await fs.promises.mkdir(pluginExecutableDirectory, {
        recursive: true,
      });
    } catch (error) {
      console.error('Failed to create external plugin directory:', error);
      return;
    }

    const response = await fetch(pluginExecutableBucketURL, {
      agent: getAgent(),
    });
    if (!response.ok) {
      console.error(
        'Failed to fetch external plugin update information:',
        response.statusText,
      );
      return;
    }
    const headerChecksum = await response.headers.get('x-amz-meta-sha256sum');
    if (!headerChecksum) {
      console.error(
        'No SHA256 checksum found in external plugin update response headers',
      );
      return;
    }

    const previousChecksum = await getHash(pluginExecutablePath);
    console.log('Current external plugin SHA256 checksum:', previousChecksum);
    if (previousChecksum === headerChecksum) {
      console.log('External plugin is already up to date, no update needed');
      return;
    }

    if (!response.body) {
      console.error(
        'No response body found in updatable plugin update response',
      );
      return;
    }

    const fileStream = fs.createWriteStream(pluginTempPath);
    response.body.pipe(fileStream);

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
    if (downloadedFileChecksum !== headerChecksum) {
      console.error(
        'SHA256 checksum mismatch for external plugin update. Expected:',
        headerChecksum,
        'but got:',
        downloadedFileChecksum,
      );
      return;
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

    // systemctl restart
    try {
      await promiseExec(`systemctl restart ${pluginServiceName}`);
      console.log('External plugin service restarted successfully');
    } catch (error) {
      console.error('Failed to restart external plugin service:', error);
    }
  },
  interval: 60000,
};

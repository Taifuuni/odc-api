import {
  DISABLE_PLUGIN,
  ENABLE_PLUGIN,
  getAllPluginsForState,
  PluginState,
  START_PLUGIN,
  STOP_PLUGIN,
} from 'sqlite/plugins';
import { IService } from '../types';
import { execSync } from 'child_process';

export const startPlugin = async (plugin: string) => {
  if (!plugin) {
    return;
  }
  try {
    await execSync(ENABLE_PLUGIN + plugin, {
      encoding: 'utf-8',
    });
    await execSync(START_PLUGIN + plugin, {
      encoding: 'utf-8',
    });
  } catch (e) {
    console.log(`Error in starting plugin ${plugin}`, e);
  }
};

export const stopPlugin = async (plugin: string) => {
  if (!plugin) {
    return;
  }
  try {
    await execSync(STOP_PLUGIN + plugin, {
      encoding: 'utf-8',
    });
    await execSync(DISABLE_PLUGIN + plugin, {
      encoding: 'utf-8',
    });
  } catch (e) {
    console.log(`Error in stopping plugin ${plugin}`, e);
  }
};

export const PluginService: IService = {
  execute: async () => {
    const plugins = await getAllPluginsForState(PluginState.ENABLED);
    if (plugins && plugins.length > 0) {
      for (let i = 0; i < plugins.length; i++) {
        await startPlugin(plugins[i]);
      }
    }
  },
  delay: 500,
};

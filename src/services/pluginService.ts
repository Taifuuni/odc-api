import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { IService } from '../types';
import { execSync } from 'child_process';
import { BEEKEEPER_PLUGIN, EXTERNAL_PLUGIN_CONFIG_PATH } from 'config/bee';
import { Instrumentation } from 'util/instrumentation';
import { readFile } from 'fs/promises';

export const ENABLE_PLUGIN = 'systemctl enable ';
export const START_PLUGIN = 'systemctl start ';
export const DISABLE_PLUGIN = 'systemctl disable ';
export const STOP_PLUGIN = 'systemctl stop ';

export let allPlugins: string[] = [BEEKEEPER_PLUGIN];
export let updatablePlugins: PluginConfig[] = [];

export interface PluginConfig {
  name: string;
  executable: string;
  service: string;
  updatable: boolean;
}

export const readAndUpdatePlugins = async () => {
  allPlugins = [BEEKEEPER_PLUGIN];
  updatablePlugins = [];
  try {
    const data = await readFile(EXTERNAL_PLUGIN_CONFIG_PATH, 'utf-8');
    const plugins = (JSON.parse(data).plugins || []) as PluginConfig[];
    for (const plugin of plugins) {
      allPlugins.push(plugin.name);
      if (plugin.updatable) {
        updatablePlugins.push(plugin);
      }
    }
  } catch (e) {
    console.log('Error reading external plugin config:', e);
    return;
  }
  console.log('All plugins:', allPlugins);
  console.log('Updatable plugins:', updatablePlugins);
};

export const startPlugin = async (plugin: string) => {
  if (!plugin) {
    console.log('startPlugin - plugin not provided');
    return;
  }
  console.log('startPlugin - plugin:', plugin);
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
    console.log('stopPlugin - plugin not provided');
    return;
  }

  console.log('stopPlugin - plugin:', plugin);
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
        Instrumentation.add({
          event: 'DashcamPluginStarted',
          message: JSON.stringify({
            plugin: plugins[i],
          }),
        });
      }
    }
  },
  delay: 500,
};

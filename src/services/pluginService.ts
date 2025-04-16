import { getAllPluginsForState, PluginState } from 'sqlite/plugins';
import { IService } from '../types';
import { execSync } from 'child_process';
import { BEEKEEPER_PLUGIN } from 'config/bee';
import { Instrumentation } from 'util/instrumentation';

export const ENABLE_PLUGIN = 'systemctl enable ';
export const START_PLUGIN = 'systemctl start ';
export const DISABLE_PLUGIN = 'systemctl disable ';
export const STOP_PLUGIN = 'systemctl stop ';

export const allPlugins = [BEEKEEPER_PLUGIN];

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

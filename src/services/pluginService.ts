import {
  getAllPluginsForState,
  getPluginState,
  PluginState,
  setPluginState,
} from 'sqlite/plugins';
import { IService } from '../types';
import { execSync } from 'child_process';
import { BEEKEEPER_PLUGIN, EXTERNAL_PLUGIN_CONFIG_PATH } from 'config/bee';
import { Instrumentation } from 'util/instrumentation';
import { readFile } from 'fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import { UserConfig, UserConfigUpdateListener } from 'types/userConfig';

const VIDEO_CAPTURE_PLUGIN = 'video-capture-plugin';
const NEED_VIDEO = new Set([BEEKEEPER_PLUGIN, VIDEO_CAPTURE_PLUGIN]);

export const ENABLE_PLUGIN = 'systemctl enable ';
export const START_PLUGIN = 'systemctl start ';
export const DISABLE_PLUGIN = 'systemctl disable ';
export const STOP_PLUGIN = 'systemctl stop ';

export let allPlugins: string[] = [BEEKEEPER_PLUGIN];
export let updatablePlugins: PluginConfig[] = [];
export let allPluginConfigs: PluginConfig[] = [];

export interface PluginConfig {
  name: string;
  executable: string;
  service: string;
  directoryName: string;
  updatable: boolean;
  enabled: boolean;
}

export const updatePluginLists = async (pluginConfigs: PluginConfig[]) => {
  allPlugins = [BEEKEEPER_PLUGIN];
  updatablePlugins = [];
  allPluginConfigs = pluginConfigs;
  try {
    for (const plugin of pluginConfigs) {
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

let userPluginName: string | undefined;
export const getUserPluginName = () => {
  if (userPluginName) {
    return userPluginName;
  }
  const data = readFileSync(EXTERNAL_PLUGIN_CONFIG_PATH, 'utf-8');
  const plugins = (JSON.parse(data).plugins || []) as PluginConfig[];
  userPluginName = plugins[0].name;
  return userPluginName;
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

// called by getUserConfigService when config is updated
export const pluginOnUserConfigUpdated: UserConfigUpdateListener = async (
  userConfig: UserConfig,
) => {
  try {
    console.log('pluginOnUserConfigUpdated reached');
    const plugins = userConfig.plugins || [];

    updatePluginLists(plugins);
    // Snapshot of currently enabled plugins BEFORE any state changes
    const previouslyEnabledPlugins = await getAllPluginsForState(
      PluginState.ENABLED,
    );

    // turn on/off external plugins based on user config
    for (const plugin of plugins) {
      const pluginState = plugin.enabled
        ? PluginState.ENABLED
        : PluginState.DISABLED;
      await setPluginState(plugin.name, pluginState);
      Instrumentation.add({
        event: 'DashcamPluginConfigUpdated',
        message: JSON.stringify({
          plugin: plugin.name,
          state: pluginState,
        }),
      });
    }

    //Disable all plugins which are not returned by server.
    //Note: Beekeeper plugin is exempted from this
    const enabledPluginsFromDb = await getAllPluginsForState(
      PluginState.ENABLED,
    );
    if (enabledPluginsFromDb && enabledPluginsFromDb.length > 0) {
      for (const plugin of enabledPluginsFromDb) {
        if (!allPlugins.includes(plugin) && plugin !== BEEKEEPER_PLUGIN) {
          await setPluginState(plugin, PluginState.DISABLED);
          Instrumentation.add({
            event: 'DashcamPluginConfigUpdated',
            message: JSON.stringify({
              plugin: plugin,
              state: PluginState.DISABLED,
            }),
          });
        }
      }
    }

    // Restart map-ai if a video-needing plugin was just enabled
    // and none was previously enabled. This ensures the video
    // pipeline is initialized.
    const enabledPluginsAfterUpdate = await getAllPluginsForState(
      PluginState.ENABLED,
    );
    const hadVideoPlugin = previouslyEnabledPlugins
      ? previouslyEnabledPlugins.some(p => NEED_VIDEO.has(p))
      : false;
    const hasVideoPlugin = enabledPluginsAfterUpdate
      ? enabledPluginsAfterUpdate.some(p => NEED_VIDEO.has(p))
      : false;

    if (hasVideoPlugin && !hadVideoPlugin) {
      console.log(
        'Video plugin newly enabled, restarting map-ai to enable video pipeline',
      );
      Instrumentation.add({
        event: 'DashcamRestartMapAiForVideoPlugin',
        message: JSON.stringify({
          reason: 'video_plugin_enabled',
        }),
      });
      execSync('systemctl restart map-ai', { encoding: 'utf-8' });
    }
  } catch (e) {
    console.log('Error setting user plugin state', e);
  }
};

export const isUserPluginEnabled: () => Promise<boolean> = async () => {
  const userPluginName = getUserPluginName();
  const state = await getPluginState(userPluginName);
  return state === PluginState.ENABLED;
};

export const initializeUserPlugin = () => {
  console.log('initializing user plugin');
  const userPluginName = getUserPluginName();
  if (existsSync(`/data/plugins/${userPluginName}/${userPluginName}`)) {
    console.log('user plugin already found');
    return;
  }
  if (!existsSync(`/data/plugins/${userPluginName}/`)) {
    mkdirSync(`/data/plugins/${userPluginName}/`, { recursive: true });
  }
  execSync(
    `ln -s /opt/${userPluginName}/${userPluginName} /data/plugins/${userPluginName}/${userPluginName}`,
  );
  console.log('initialized user plugin');
};

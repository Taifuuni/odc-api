import { forceGnssLogin } from 'services/bkGnssAuth';
import { startPlugin, stopPlugin } from 'services/pluginService';
import { getAsync, runAsync } from 'sqlite';
import { DataSource } from 'typeorm';
import { Plugins } from '../entities/entities/Plugins';
import { BEEKEEPER_PLUGIN } from 'config/bee';

export enum PluginState {
  ENABLED = 'enabled',
  DISABLED = 'disabled',
}

export const loadPluginsToDb = async (
  dataSource: DataSource,
  allplugins: string[],
): Promise<void> => {
  console.log('LOG: loadPluginsToDb', allplugins);
  try {
    const pluginRepo = dataSource.getRepository(Plugins);
    await pluginRepo
      .createQueryBuilder()
      .insert()
      .values(
        allplugins.map(pluginName => ({
          plugin: pluginName,
          state: PluginState.DISABLED,
        })),
      )
      .orIgnore()
      .execute();
  } catch (error) {
    console.error('Error during loading plugins to db via TypeORM:', error);
  }
};

export const setPluginState = async (
  plugin: string,
  state: PluginState,
): Promise<boolean> => {
  const insertSQL = `INSERT OR REPLACE INTO plugins (plugin, state) VALUES (?, ?)`;
  console.log('setPluginState: ', plugin, state);
  try {
    const currentPluginStateIfPresent = await getPluginState(plugin);
    console.log(
      'setPluginState: current plugin state: ',
      currentPluginStateIfPresent,
      'new state: ',
      state,
    );
    if (currentPluginStateIfPresent && currentPluginStateIfPresent === state) {
      console.log('Plugin already in the desired state');
      return true;
    }
    await runAsync(insertSQL, [plugin, state ?? PluginState.DISABLED]);
    forceGnssLogin();
    switch (state) {
      case PluginState.ENABLED:
        await startPlugin(plugin);
        return true;
      case PluginState.DISABLED:
        await stopPlugin(plugin);
        return true;
      default:
        return true;
    }
  } catch (error) {
    console.error('Error during inserting into plugins table:', error);
    return false;
  }
};

export const getPluginState = async (
  plugin: string,
): Promise<PluginState | null> => {
  const selectSQL = `SELECT state FROM plugins WHERE plugin = ?`;

  try {
    const rows = (await getAsync(selectSQL, [plugin])) as {
      plugin: string;
      state: PluginState;
    }[];
    const value = rows[0]?.state ? rows[0].state : null;
    return value;
  } catch (error) {
    console.error('Error during fetching from plugins  table:', error);
    return null;
  }
};

export const getAllPlugins = async (): Promise<
  | {
      plugin: string;
      state: PluginState;
    }[]
  | null
> => {
  const selectSQL = `SELECT plugin, state FROM plugins`;

  try {
    const rows = (await getAsync(selectSQL, [])) as {
      plugin: string;
      state: PluginState;
    }[];
    return rows;
  } catch (error) {
    console.error('Error during fetching all plugins:', error);
    return null;
  }
};

export const getAllPluginsForState = async (state: PluginState) => {
  const selectSQL = `SELECT plugin, state FROM plugins WHERE  state = ?`;

  try {
    const rows = (await getAsync(selectSQL, [state])) as {
      plugin: string;
      state: PluginState;
    }[];
    const pluginArray = rows.map(row => row.plugin);
    return pluginArray;
  } catch (error) {
    console.error('Error during fetching plugins for key like:', error);
    return null;
  }
};

export const getAllEnabledNonBeekeeperPlugins = async () => {
  const enabledPlugins =
    (await getAllPluginsForState(PluginState.ENABLED)) || [];
  return enabledPlugins.filter((p: string) => p !== BEEKEEPER_PLUGIN);
};

export const disableAllPlugins = async (): Promise<void> => {
  const plugins = await getAllPlugins();
  if (plugins) {
    for (const { plugin, state } of plugins) {
      try {
        console.log(`Disabling plugin: ${plugin} with current state: ${state}`);
        await setPluginState(plugin, PluginState.DISABLED);
        await stopPlugin(plugin);
      } catch (error) {
        console.error(`Error disabling plugin ${plugin}:`, error);
      }
    }
  }
};

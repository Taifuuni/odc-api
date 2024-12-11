import { startPlugin, stopPlugin } from 'services/pluginService';
import { getAsync, runAsync } from 'sqlite';

export const ENABLE_PLUGIN = 'systemctl enable ';
export const START_PLUGIN = 'systemctl start ';
export const DISABLE_PLUGIN = 'systemctl disable ';
export const STOP_PLUGIN = 'systemctl stop ';

export enum PluginState {
  ENABLED = 'enabled',
  DISABLED = 'disabled',
}
export const setPlugin = async (
  plugin: string,
  state?: PluginState,
): Promise<boolean> => {
  const insertSQL = `INSERT OR REPLACE INTO plugins (plugin, state) VALUES (?, ?)`;

  try {
    const currentPluginStateIfPresent = await getPluginState(plugin);
    if(currentPluginStateIfPresent && currentPluginStateIfPresent === state) {
      return true;
    }
    await runAsync(insertSQL, [plugin, state ?? PluginState.DISABLED]);
    switch (state) {
      case PluginState.ENABLED:
        startPlugin(plugin);
        return true;
      case PluginState.DISABLED:
        stopPlugin(plugin);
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
    const value = rows[0]?.state ? JSON.parse(rows[0].state) : undefined;
    return value;
  } catch (error) {
    console.error('Error during fetching from plugins  table:', error);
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

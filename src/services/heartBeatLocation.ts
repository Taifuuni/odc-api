import { sendHeartBeatCellEvery8m } from 'util/heartbeat/location';
import { IService } from '../types';
import { getAllEnabledNonBeekeeperPlugins } from 'sqlite/plugins';
export const HeartBeatLocationService: IService = {
  execute: async () => {
    const enabledPlugins = await getAllEnabledNonBeekeeperPlugins();
    if (enabledPlugins.length === 0) {
      return;
    }
    await sendHeartBeatCellEvery8m(enabledPlugins);
  },
  interval: 5 * 60 * 1000, //Every 5minutes
};

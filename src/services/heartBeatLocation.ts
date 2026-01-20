import { sendHeartBeatCellEvery8m } from 'util/heartbeat/location';
import { IService } from '../types';
import { isUserPluginEnabled } from 'services/pluginService';
export const HeartBeatLocationService: IService = {
  execute: async () => {
    if (!(await isUserPluginEnabled())) {
      return;
    }
    await sendHeartBeatCellEvery8m();
  },
  interval: 5 * 60 * 1000, //Every 5minutes
};

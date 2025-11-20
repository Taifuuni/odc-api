import { BEEKEEPER_PLUGIN } from 'config/bee';
import { IService } from '../types';
import { execAsync } from 'util/index';
import { getUserPluginName } from './pluginService';

export const LogSystemctlStatus: IService = {
  execute: async () => {
    try {
      const userPluginService = getUserPluginName();
      const services = [
        'odc-api',
        'lte',
        'hivemapper-data-logger',
        'redis',
        'redis-handler',
        'map-ai',
        BEEKEEPER_PLUGIN,
        'depthai_gate',
        'hivemapper-folder-purger',
        'cpu-mem-logger',
        userPluginService,
      ];
      const stdout = await execAsync(
        `systemctl status ${services.join(' ')} --no-pager --lines=0 | grep '\\sLoaded: ' -C 1 || true`,
      );
      console.log('Service statuses: \n', stdout);
    } catch (e) {
      console.log(`Error getting services status ${e}`);
    }
  },
  interval: 300000, // every 5 minutes
};

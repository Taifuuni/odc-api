import { IService } from '../types';
import { getLteDataUsageHourly } from 'util/dataUsage';
import { isLTEHealthy } from 'util/lte';
import { Instrumentation } from 'util/instrumentation';

export const LogLteUsageService: IService = {
  execute: async () => {
    if (!(await isLTEHealthy())) {
      console.log('LTE is not healthy, skipping logging LTE usage');
      return;
    }

    try {
      const data = await getLteDataUsageHourly();
      Instrumentation.add({
        event: 'DashcamLTEUsage',
        message: JSON.stringify({
          data,
        }),
      });
    } catch (e) {
      console.log(`Error logging LTE usage: ${e}`);
    }
  },
  interval: 30 * 60 * 1000, // every 30 minutes
};

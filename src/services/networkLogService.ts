import { exec } from 'child_process';
import { IService } from '../types';
import { LTE_INTERFACE_NAME } from 'util/lte';
import { WIFI_CLIENT_INTERFACE_NAME } from './wifiClientService';

export const NetworkLogService: IService = {
  interval: 10 * 60000, // every 10 minutes

  execute: async () => {
    console.log('📡 Capturing nethogs per-process bandwidth snapshot...');
    exec(
      `nethogs -a -t -c 3 ${LTE_INTERFACE_NAME} ${WIFI_CLIENT_INTERFACE_NAME}`,
      { maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          console.error('❌ Error running nethogs:', err);
          return;
        }
        if (stderr) {
          console.error('nethogs stderr:', stderr);
        }
        console.log(stdout.trim());
      },
    );
  },
};

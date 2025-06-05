import { exec } from 'child_process';
import { IService } from '../types';

export const NetworkLogService: IService = {
  interval: 10 * 60000, // every 10 minutes

  execute: async () => {
    console.log('📡 Capturing nethogs per-process bandwidth snapshot...');
    exec(
      'nethogs -t -c 1',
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

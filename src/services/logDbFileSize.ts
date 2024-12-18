import { exec } from 'child_process';
import { IService } from '../types';
import { Instrumentation } from 'util/instrumentation';
import { resetSensorData } from 'sqlite/common';
import { getConfig } from 'sqlite/config';
import { getDbPath, DB_KEY } from 'sqlite';

export const DB_HIGHWATERMARK = 300 * 1024 * 1024; // 300MB

export const LogDbFileSize: IService = {
  execute: async () => {
    if (await getConfig('isEndToEndTestingEnabled')) return;
    
    try {

      const dbPath = getDbPath(DB_KEY.ODC_API);
      if (dbPath) {
        exec(`du -b ${dbPath}`, (error, stdout) => {
          if (error) {
            console.log(error);
            return;
          }
          const dbFileSize = parseInt(stdout.split('\t')[0]);
  
          if (dbFileSize > DB_HIGHWATERMARK) {
            resetSensorData();
            Instrumentation.add({
              event: 'DashcamCleanedUpSensorData',
              size: dbFileSize,
            });
          } else {
            Instrumentation.add({
              event: 'DashcamDbFileSize',
              size: dbFileSize,
            });
          }
        });
      }
    } catch (error: unknown) {
      console.log(error);
    }
  },
  interval: 600000, // every 10 minutes
};

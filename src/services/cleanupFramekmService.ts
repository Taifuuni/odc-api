// Clean up old framekms

import { IService } from 'types';
import { fetchGNSSLatestSample, isGpsLock } from './heartBeat';
import { FRAMEKM_ROOT_FOLDER, FRAMEKM_SHORT_ROOT_FOLDER, METADATA_ROOT_FOLDER } from 'config';
import { glob } from 'glob';
import { unlinkIfExists } from 'util/lte';
import path from 'path';
import { Instrumentation } from 'util/instrumentation';

const cleanupFrameKm = async (metadataName: string) => {
  const framekm = path.basename(metadataName, '.json');
  await unlinkIfExists(path.join(FRAMEKM_ROOT_FOLDER, framekm));
  await unlinkIfExists(path.join(FRAMEKM_SHORT_ROOT_FOLDER, framekm));
  await unlinkIfExists(path.join(METADATA_ROOT_FOLDER, framekm) + '.json');
};

const MAX_ELAPSED_TIME = 10 * 24 * 60 * 60 * 1000; // 10 days in milliseconds

let cleanupRanOnce = false;

export const CleanupFramekmService: IService = {
  execute: async () => {
    try {
      if (cleanupRanOnce) {
        return;
      }

      const gnssSample = await fetchGNSSLatestSample();
      if (!isGpsLock(gnssSample)) {
        console.log('GPS is not locked, skipping cleanup');
        return;
      }

      if (gnssSample.time_resolved !== 1) {
        console.log('GPS time is not resolved, skipping cleanup');
        return;
      }

      cleanupRanOnce = true;
      console.log('GPS is locked, proceeding with cleanup');

      const currentGpsTime = new Date(gnssSample.timestamp).getTime();
      console.log(`Current GPS time: ${currentGpsTime}`);

      const metadataFiles = await glob(`${METADATA_ROOT_FOLDER}/*.json`);
      const deletedFrameKms = [];
      const skippedFrameKms = [];
      for (const metadatafile of metadataFiles) {
        const match = metadatafile.match(/km_(\d{8}_\d{6})/);
        if (!match) {
          skippedFrameKms.push(metadatafile);
          console.log(`Invalid file name: ${metadatafile}`);
          continue;
        }

        const datetimeStr = match[1]; // "20240318_162913"

        // Convert to a format JavaScript Date can parse: "2024-03-18T16:29:13"
        const formatted = datetimeStr.replace(
          /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/,
          "$1-$2-$3T$4:$5:$6"
        );
      
        const timestampMs = new Date(formatted).getTime();
        if (isNaN(timestampMs)) {
          skippedFrameKms.push(metadatafile);
          console.log(`Invalid date format in file name: ${metadatafile}, skipping`);
          continue;
        }

        if (currentGpsTime - timestampMs > MAX_ELAPSED_TIME) {
          deletedFrameKms.push(metadatafile);
          console.log(`Deleting framekm ${metadatafile} because it's older than 10 days`);
          await cleanupFrameKm(metadatafile);
        }
      }

      Instrumentation.add({
        event: 'DashcamFrameKmCleanupSuccess',
        message: JSON.stringify({
          deletedFrameKms,
          skippedFrameKms
        }),
      });
      
      console.log('CleanupFramekmService finished');
    } catch (e: unknown) {
      console.log(e);
      Instrumentation.add({
        event: 'DashcamFrameKmCleanupFailure',
        message: JSON.stringify({
          error: e,
        }),
      });
    }
  },
  interval: 60000,
}

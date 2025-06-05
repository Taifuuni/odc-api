import { exec, spawn } from 'child_process';
import {
  FRAMEKM_CLEANUP_SCRIPT,
  FRAMEKM_ROOT_FOLDER,
  FRAMEKM_SHORT_ROOT_FOLDER,
  METADATA_ROOT_FOLDER,
  PUBLIC_FOLDER,
} from 'config';
import { Instrumentation } from 'util/instrumentation';
import { IService } from '../types';
import { isIntegrityCheckDone } from './integrityCheck';
import {
  deleteFrameKm,
  getFirstRecord,
  getFrameKmsCount,
} from 'sqlite/framekm';

const SPACE_LEFT_WATERMARK_GB = 2;
const SPACE_LEFT_WARNING_GB = SPACE_LEFT_WATERMARK_GB + 3;

let isAppConnectionRequired = false;
export const isCameraRunningOutOfSpace = () => {
  return isAppConnectionRequired;
};

export const setIsAppConnectionRequired = (
  _isAppConnectionRequired: boolean,
) => {
  isAppConnectionRequired = _isAppConnectionRequired;
};

let firedYellowLightEvent = false;
let firedCleanupEvent = false;

export const TrackDownloadDebtService: IService = {
  execute: async () => {
    try {
      // Get available free space (in bytes) from the filesystem containing PUBLIC_FOLDER.
      exec(`df --output=avail -B1 /data`, async (error, stdout) => {
        if (!error) {
          const freeSpaceStr = stdout.split('\n')[1]?.trim();
          const freeSpace = freeSpaceStr ? Number(freeSpaceStr) : 0;
          console.log('Free space: ' + freeSpace + ' bytes');
          Instrumentation.add({
            event: 'DashcamDiskFreeSpace',
            size: freeSpace,
          });

          const freeThresholdBytes =
            SPACE_LEFT_WATERMARK_GB * 1024 * 1024 * 1024;
          const warningThresholdBytes =
            SPACE_LEFT_WARNING_GB * 1024 * 1024 * 1024;

          // If free space is below warning threshold, mark that an app connection is required.
          if (freeSpace < warningThresholdBytes) {
            isAppConnectionRequired = true;
            if (!firedYellowLightEvent) {
              firedYellowLightEvent = true;
              Instrumentation.add({
                event: 'DashcamShowedOutOfSpaceWarning',
                size: freeSpace,
              });
            }
            if (freeSpace < freeThresholdBytes && isIntegrityCheckDone()) {
              try {
                const countFrameKms = await getFrameKmsCount(false);
                if (countFrameKms > 300) {
                  for (let i = 0; i < 10; i++) {
                    const firstRecord = await getFirstRecord();
                    const firstKmId = firstRecord?.fkm_id;
                    if (Number(firstKmId) > 0) {
                      await deleteFrameKm(firstKmId);
                    }
                  }
                  Instrumentation.add({
                    event: 'DashcamFreeUpSpace',
                    message: JSON.stringify({
                      freeSpace,
                      count: countFrameKms,
                    }),
                  });
                }
              } catch (error: unknown) {
                console.log('Error cleaning up FrameKMs', error);
              }
              try {
                const cleanupScript = spawn('sh', [
                  FRAMEKM_CLEANUP_SCRIPT,
                  FRAMEKM_ROOT_FOLDER,
                  METADATA_ROOT_FOLDER,
                  FRAMEKM_SHORT_ROOT_FOLDER,
                  String(SPACE_LEFT_WATERMARK_GB),
                ]);

                cleanupScript.stdout.on('data', data => {
                  console.log(data.toString());
                });

                cleanupScript.stderr.on('data', data => {
                  console.log('stderr: ' + data.toString());
                });

                cleanupScript.on('error', err => {
                  if (!firedCleanupEvent) {
                    firedCleanupEvent = true;
                    Instrumentation.add({
                      event: 'DashcamRemovedOldFiles',
                      size: freeSpace,
                      message: 'Failed executing script',
                    });
                  }
                  console.log('Error executing script: ' + err);
                });

                cleanupScript.on('close', code => {
                  if (!firedCleanupEvent) {
                    firedCleanupEvent = true;
                    Instrumentation.add({
                      event: 'DashcamRemovedOldFiles',
                      size: freeSpace,
                      message: 'Successfully executed',
                    });
                  }
                  console.log(`Cleanup script exited with code ${code}`);
                });
              } catch (error: unknown) {
                console.log(error);
              }
            }
          } else {
            isAppConnectionRequired = false;
          }
        }
      });
    } catch (e: unknown) {
      console.log(e);
    }
  },
  interval: 219909,
};

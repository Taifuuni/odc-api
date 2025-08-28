import { exec, execFile, spawn } from 'child_process';
import path from 'path';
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

const DATA_ROOT = '/data';
const RECORDING_DIR = '/data/recording';

const SPACE_LEFT_WATERMARK_GB = 2;
const SPACE_LEFT_WARNING_GB = SPACE_LEFT_WATERMARK_GB + 3;

let isAppConnectionRequired = false;
export const isCameraRunningOutOfSpace = () => isAppConnectionRequired;
export const setIsAppConnectionRequired = (v: boolean) => {
  isAppConnectionRequired = v;
};

let firedYellowLightEvent = false;
let firedCleanupEvent = false;

function duImmediateChildren(
  dir: string,
  timeoutMs = 20_000,
): Promise<Record<string, number>> {
  return new Promise(resolve => {
    const shell = `
set -e
find "${dir}" -mindepth 1 -maxdepth 1 -print0 2>/dev/null \
  | xargs -0 -r du -s -B1 -x 2>/dev/null
`;
    const child = spawn('sh', ['-lc', shell], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    child.stdout.on('data', d => {
      stdout += d.toString();
    });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        console.log('Error killing child process');
      }
    }, timeoutMs);

    child.on('close', () => {
      clearTimeout(timer);
      const result: Record<string, number> = {};
      for (const line of stdout.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const tabIdx = trimmed.indexOf('\t');
        if (tabIdx <= 0) continue;
        const sizeStr = trimmed.slice(0, tabIdx);
        const fullPath = trimmed.slice(tabIdx + 1);
        const name = path.basename(fullPath);
        const size = Number(sizeStr);
        if (!Number.isNaN(size) && name) result[name] = size;
      }
      console.log(result);
      resolve(result);
    });

    child.on('error', () => resolve({}));
  });
}

export const TrackDownloadDebtService: IService = {
  execute: async () => {
    try {
      exec(`df --output=avail -B1 ${DATA_ROOT}`, async (error, stdout) => {
        if (!error) {
          const freeSpaceStr = stdout.split('\n')[1]?.trim();
          const freeSpace = freeSpaceStr ? Number(freeSpaceStr) : 0;

          const [dataBreakdown, recordingBreakdown] = await Promise.all([
            duImmediateChildren(DATA_ROOT),
            duImmediateChildren(RECORDING_DIR),
          ]);

          console.log('Free space: ' + freeSpace + ' bytes');
          Instrumentation.add({
            event: 'DashcamDiskFreeSpace',
            size: freeSpace,
            message: JSON.stringify({
              dataBreakdown,
              recordingBreakdown,
            }),
          });

          const freeThresholdBytes =
            SPACE_LEFT_WATERMARK_GB * 1024 * 1024 * 1024;
          const warningThresholdBytes =
            SPACE_LEFT_WARNING_GB * 1024 * 1024 * 1024;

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

                cleanupScript.stdout.on('data', data =>
                  console.log(data.toString()),
                );
                cleanupScript.stderr.on('data', data =>
                  console.log('stderr: ' + data.toString()),
                );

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

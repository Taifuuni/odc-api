import { exec, execSync } from 'child_process';
import { CAMERA_TYPE, CMD, WIFI_INTERFACE } from 'config';
import { setConfig } from 'sqlite/config';
import { CameraType, IService } from 'types';
import { execAsync, sleep } from 'util/index';
import { Instrumentation } from 'util/instrumentation';

export const CommitFirmwareVersion: IService = {
  execute: async () => {
    try {
      // TODO: add Bee
      if (CAMERA_TYPE === CameraType.HdcS || CAMERA_TYPE === CameraType.Bee) {
        // Check if firmware update is available
        const upgradeAvailable = await checkFirmwareUpgrade();
        if (upgradeAvailable) {
          // Run health checks
          console.log(
            'Firmware upgrade is available. Proceeding with a health check',
          );
          let healthChecksPassed = await runHealthChecks();
          if (!healthChecksPassed) {
            console.log('Health checks failed. Retrying in 10 seconds');
            await sleep(10000);
            healthChecksPassed = await runHealthChecks();
            if (!healthChecksPassed) {
              console.log(
                'Health checks failed again. Last attempt before giving up on this firmware version',
              );
              await sleep(10000);
              healthChecksPassed = await runHealthChecks();
            }
          }
          if (healthChecksPassed) {
            // If all health checks passed, commit firmware update
            console.log('Committing the firmware');
            exec('mender --commit', (err, stdout, stderr) => {
              if (err) {
                console.log('Mender Commit failed', err);
                Instrumentation.add({
                  event: 'DashcamCommitFailed',
                  message: JSON.stringify({ error: err, stdout, stderr }),
                });
              } else {
                console.log('Firmware successfully committed.');
                setConfig('isInitialised', false);
                //delete all firmware files after successful install to save space. This deletes all raucb files via app and LTE downloads
                execSync(CMD.DELETE_FIRMWARE_FILES, {
                  encoding: 'utf-8',
                });
                Instrumentation.add({
                  event: 'DashcamCommitSuccess',
                  message: JSON.stringify({ stdout }),
                });
              }
            });
          }
        } else {
          console.log('Firmware upgrade is not available. All good');
        }
      }
    } catch (error: unknown) {
      console.error(error);
    }
  },
  delay: 10000,
};

async function checkFirmwareUpgrade() {
  return new Promise((resolve, reject) => {
    exec('fw_printenv -n upgrade_available', (error, stdout) => {
      if (error) {
        reject(error);
      } else {
        resolve(stdout.trim() === '1');
      }
    });
  });
}

async function runHealthChecks() {
  let lastCheckedService = '';
  try {
    // Check network interface operstate
    lastCheckedService = 'wifi';
    const operstate = await execAsync(
      `cat /sys/class/net/${WIFI_INTERFACE}/operstate`,
    );
    if (operstate.trim() !== 'up') {
      console.log(
        'Watch out: Wifi interface is NOT healthy. Health check failed',
      );
      return false;
    }

    const servicesToCheck = [
      'hostapd',
      'dnsmasq',
      'hivemapper-data-logger',
      'odc-api',
    ];
    for (const service of servicesToCheck) {
      // Check if service is active
      lastCheckedService = service;
      await execAsync(`systemctl is-active --quiet ${service}`);
    }

    return true; // All checks passed
  } catch (error) {
    console.log(
      `Health check failed cause ${lastCheckedService} was not active.`,
    );
    return false; // Health check failed
  }
}

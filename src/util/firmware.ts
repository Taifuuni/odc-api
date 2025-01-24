import { spawn, execSync } from 'child_process';
import { CAMERA_TYPE } from 'config';
import { CameraType } from 'types';

const HDC_ROOT = '/mnt/data/';
const HDCS_ROOT = '/data/';
const MENDER_PATH = HDCS_ROOT + 'core.mender';
const FIP_PATH = HDCS_ROOT + 'fip.bin';

enum InstallStatus {
  Idle = 'Idle',
  Installing = 'Installing',
  Failed = 'Failed',
  Completed = 'Completed',
}

interface InstallProgress {
  status: InstallStatus;
  message: string;
  error?: string;
  percentage?: number;
}

class FirmwareManager {
  private static instance: FirmwareManager;
  private message: string;
  private errorSeen: boolean;
  private currentStatus: InstallStatus;
  private percentage: number;

  private constructor() {
    this.message = '';
    this.errorSeen = false;
    this.currentStatus = InstallStatus.Idle;
    this.percentage = 0;
  }

  public static getInstance(): FirmwareManager {
    if (!FirmwareManager.instance) {
      FirmwareManager.instance = new FirmwareManager();
    }
    return FirmwareManager.instance;
  }

  public getProgress(): InstallProgress {
    return {
      status: this.currentStatus,
      message: this.message,
      error: this.errorSeen ? this.message : undefined,
      percentage: this.percentage,
    };
  }

  private updateStatus(
    status: InstallStatus,
    message: string,
    isError = false,
    percentage?: number,
  ) {
    this.currentStatus = status;
    this.message = message;
    this.errorSeen = isError;
    if (percentage !== undefined) {
      this.percentage = percentage;
    }
  }

  private getLatestPercentage(log: string): number {
    const lines = log.split('\n');
    const percentageRegex = /(\d{1,3})%/;
    // Start from the end to find the first line with a percentage
    for (let i = lines.length - 1; i >= 0; i--) {
      const match = lines[i].match(percentageRegex);
      if (match) {
        return parseInt(match[1], 10);
      }
    }
    return 0;
  }

  private runSpawn(cmd: string) {
    this.updateStatus(InstallStatus.Installing, 'Installation in progress...');

    const child = spawn(cmd, { shell: true });
    let output = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', data => {
      output += data.toString();
      const percentage = this.getLatestPercentage(output);
      this.updateStatus(
        InstallStatus.Installing,
        `Percentage: ${percentage}%`,
        false,
        percentage,
      );
    });

    child.on('error', error => {
      this.updateStatus(
        InstallStatus.Failed,
        `Error: ${error.toString()}`,
        true,
      );
      console.error(`Error in Spawn process for cmd ${cmd}: ${error}`);
    });

    child.on('close', (code, err) => {
      console.log(`Installation completed with code ${code} and error ${err}`);
      if (code !== 0) {
        const errMsg = `Installation failed with code ${code}${
          err ? `: ${err}` : ''
        }`;
        this.updateStatus(InstallStatus.Failed, errMsg, true);
        console.error(
          `Closing spawn due to error for cmd ${cmd}: ${err?.toString()}`,
        );
      } else {
        this.updateStatus(
          InstallStatus.Completed,
          `Installation completed successfully with code ${code}${
            err ? ' and with error:' + err : ''
          }`,
        );
      }
    });
  }

  public installFirmware(firmwareFile: string) {
    if(this.currentStatus === InstallStatus.Installing) {
      return { output: 'received install command' };
    }
    try {
      this.updateStatus(
        InstallStatus.Installing,
        'Preparing for installation...',
      );

      if (CAMERA_TYPE === CameraType.Hdc) {
        try {
          execSync(`test -f ${HDC_ROOT + firmwareFile}`, { encoding: 'utf-8' });
        } catch (error: unknown) {
          const errMsg = 'Rauc file is not present';
          console.log(errMsg);
          this.updateStatus(InstallStatus.Failed, errMsg, true);
          return { error: errMsg };
        }
        this.runSpawn(`rauc install ${HDC_ROOT + firmwareFile}`);
        return { output: 'received install command' };
      } else if (
        CAMERA_TYPE === CameraType.HdcS ||
        CAMERA_TYPE === CameraType.Bee
      ) {
        this.updateStatus(
          InstallStatus.Installing,
          'Cleaning up existing files...',
        );
        try {
          execSync(`test -f ${MENDER_PATH} && rm ${MENDER_PATH}`, {
            encoding: 'utf-8',
          });
        } catch (error: unknown) {
          console.log('Mender file is not present, continuing...');
        }
        try {
          execSync(`test -f ${FIP_PATH} && rm ${FIP_PATH}`, {
            encoding: 'utf-8',
          });
        } catch (error: unknown) {
          console.log('Fip file is not present, continuing...');
        }
        this.runSpawn(
          `tar -xzf /data/${firmwareFile} -C /data && os-update --install ${MENDER_PATH} && movisoc-fwu -a ${FIP_PATH}`,
        );
        return { output: 'received install command' };
      } else {
        const errMsg = 'Invalid camera type';
        console.log(errMsg);
        this.updateStatus(InstallStatus.Failed, errMsg, true);
        return { error: errMsg };
      }
    } catch (error: any) {
      console.log('Error installing', error);
      this.updateStatus(
        InstallStatus.Failed,
        `Error: ${error.toString()}`,
        true,
      );
      return { error };
    }
  }
}

export default FirmwareManager;

import { InstallProgress } from './firmware';
import { compare } from 'compare-versions';

export interface LTEFirmwareUpdateStatus {
  currentFirmware: string;
  updateAvailable: boolean;
  updateFirmware: string;
  contentLength: number;
  bytesDownloaded: number;
  chunkBytesDownloaded: number;
  percentageDownloaded: number;
  updateDownloaded: boolean;
  failedDownloadAttempts: number;
  updateInstalled: boolean;
  progress?: InstallProgress;
  downloadError?: string;
  deltaUpdateAttempts: number;
}

export const updateIsValid = (
  targetVersion: string,
  currentVersion: string,
  isLoggedIn: boolean,
): boolean => {
  if (isLoggedIn) {
    return !compare(targetVersion, currentVersion, '=');
  }

  return compare(targetVersion, currentVersion, '>');
};

export const versionFromUrl = (url: string) => {
  const versionInUrl = /.*(\d{1,2}-\d{1,2}-\d{1,3}.raucb)/;
  const versionResult = versionInUrl.exec(url);
  if (versionResult == null) {
    throw new Error('Version not found in URL' + url);
  }
  return versionResult[1].replace('.raucb', '').replace(/-/g, '.');
};

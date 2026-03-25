import { exec, ExecException } from 'child_process';
import fs from 'fs';
import { CAMERA_TYPE } from 'config';
import { CameraType } from 'types';
import { promiseExec } from './common';
import { getUploadMode } from './lte';
import { FrameKmUploadMode } from 'types/motionModel';

export const DEFAULT_TIME = 1715027100000; // 2024-05-06, dashcam default time is less than this date. So once the date is bigger, we know that system time is set
let lockTime = 0;
let gnssOffsetWritten = false;

let timeSet = false;
export const isTimeSet = () => {
  return timeSet;
};

export const setTime = async (time: Date) => {
  try {
    if ((await getUploadMode()) === FrameKmUploadMode.APP) {
      await promiseExec(`date -s "${time.toISOString()}"`);
    }
  } catch (e) {
    console.log('Failed to set time', e);
  }
  timeSet = true;
};

let gnssTime = 0;
export const setGnssTime = (_gnssTime: number) => {
  gnssTime = _gnssTime;
  // Workaround for usb circular write issue on HDC
  // See https://linear.app/hivemapper/issue/IMCO-166/investigate-hdc-recording-issue
  if (CAMERA_TYPE === CameraType.Hdc && !gnssOffsetWritten) {
    const gnssOffset = gnssTime - Date.now();
    fs.writeFile('/tmp/gnss_time.txt', gnssOffset.toString(), err => {
      if (!err) {
        gnssOffsetWritten = true;
      } else {
        console.log('Failed to write gnss offset', err);
      }
    });
  }
};

export const getLatestGnssTime = () => {
  return gnssTime;
};

export const setLockTime = (ttff: number) => {
  lockTime = ttff;
};

export const getLockTime = () => {
  return {
    lockTime,
  };
};

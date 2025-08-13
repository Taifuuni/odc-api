import { readFile, write, writeFile } from 'fs';
import { CameraType, IService } from '../types';
import { fileExists } from 'util/index';
import { scheduleCronJobs } from 'util/cron';
import { exec } from 'child_process';
import {
  CAMERA_TYPE,
  CRON_CONFIG,
  CRON_EXECUTED_TASKS_PATH,
  UNPROCESSED_FRAMEKM_ROOT_FOLDER,
} from 'config';
import { jsonrepair } from 'jsonrepair';

export const InitCronService: IService = {
  execute: async () => {
    try {
      const exists = await fileExists(CRON_CONFIG);
      exec('touch ' + CRON_EXECUTED_TASKS_PATH);
      let cronJobs: any = [];
      if (exists) {
        try {
          readFile(CRON_CONFIG, (err, data) => {
            if (err) throw err;
            try {
              let fileContents = '[]';
              const output = data.toString();
              if (output) {
                try {
                  fileContents = jsonrepair(output);
                } catch (err: unknown) {
                  console.log(err);
                }
              }
              try {
                cronJobs = JSON.parse(fileContents);
              } catch (e: unknown) {
                cronJobs = [];
              }
            } catch (e: unknown) {
              console.log('Error parsing cron config', e);
            }
          });
        } catch (e: unknown) {
          console.log('Error initiating cron config', e);
        }
      }
      if (Array.isArray(cronJobs)) {
        let isAdded = cronJobs.some(
          (job: any) => job?.id === 'cleanup_cached_observations',
        );
        if (!isAdded) {
          cronJobs.push({
            cmd: 'rm -rf /data/recording/cached_observations',
            frequency: {
              oncePerDevice: true,
              delay: 10000,
            },
            id: 'cleanup_cached_observations',
            log: true,
          });
        }
        isAdded = cronJobs.some(
          (job: any) => job?.id === 'cleanup_video_cache',
        );
        if (!isAdded) {
          cronJobs.push({
            cmd: 'rm -rf /data/video',
            frequency: {
              oncePerDevice: true,
              delay: 40000,
            },
            id: 'cleanup_video_cache',
            log: true,
          });
        }
        scheduleCronJobs(cronJobs);
      }
    } catch (e: unknown) {
      console.log('Error initializing cron service', e);
    }
  },
  delay: 2000,
};

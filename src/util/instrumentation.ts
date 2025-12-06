import { API_VERSION } from 'config';
import { InstrumentationData } from 'types';
import { DopKpi, GnssDopKpi } from 'types/instrumentation';
import { Dilution } from 'types/motionModel';
import { getSessionId, getCpuLoad, getTimeFromBoot } from 'util/index';
import { GnssRecord } from 'types/sqlite';
import { getLatestGnssTime } from './lock';
import { getAsync, runAsync } from 'sqlite';
import { access } from 'fs/promises';
import { createReadStream } from 'fs';
import { constants } from 'fs';
import { createInterface } from 'readline';
import { CPU_MEM_LOG_PATH } from 'config/bee';

const VALID_DASHCAM_EVENTS = new Set([
  'DashcamLoaded',
  'DashcamReceivedFirstGpsLock',
  'DashcamFetchedFirstGpsFile',
  'DashcamFetchedFirstImages',
  'DashcamResolutionUpdated',
  'DashcamLost3dLock',
  'DashcamGot3dLock',
  'DashcamRejectedGps',
  'DashcamRepairedCursors',
  'DashcamRepairedGps',
  'DashcamSensorDataFreq',
  'DashcamCutReason',
  'DashcamMotionModelReport',
  'DashcamFailedPackingFrameKm',
  'DashcamShowedOutOfSpaceWarning',
  'DashcamShowedOldFilesWarning',
  'DashcamRemovedOldFiles',
  'DashcamNotMoving',
  'DashcamCommandExecuted',
  'DashcamDop',
  'DashcamFps',
  'DashcamML',
  'DashcamMLFailed',
  'DashcamImuFreq',
  'DashcamDbFileSize',
  'DashcamAppConnected',
  'DashcamApiRepaired',
  'DashcamPreviewImage',
  'DashcamApiError',
  'DashcamPackedFrameKm',
  'DashcamPackedPostProcessedFrameKm',
  'DashcamMLPostponed',
  'DashcamUnblocked',
  'DashcamFreeUpSpace',
  'DashcamDiskUsage',
  'DashcamInvalidFrameKm',
  'DashcamCleanedUpSensorData',
  'DashcamEmptyFrameKm',
  'DashcamCommitSuccess',
  'DashcamCommitFailed',
  'DashcamUpdatedConfig',
  'DashcamUploadPerformance',
  'DashcamReboot',
  'DashcamDepthStats',
  'DashcamDiskFreeSpace',
  'DashcamScheduledFrameKmToReprocess',
  'DashcamFirmwareUploaded',
  'DashcamFastSpeedCollection',
  'DashcamPluginStarted',
  'DashcamLog',
  'DashcamLTESignalStrength',
  'DashcamLTEModeSwitch',
  'DashcamLTENetworkOperator',
  'DashcamSplitFrameKm',
  'DashcamMetadataFailed',
  'DashcamPackagingError',
  'DashcamCustomPackagingSuccess',
  'DashcamCustomPackagingMismatch',
  'DashcamCustomPackagingError',
  'DashcamMapFeature',
  'GpsLock',
  'DashcamUSBState',
  'DashcamUpdatedModel',
  'DashcamInitiatedModelUpdate',
  'DashcamLoadedModel',
  'DashcamLTEUploadEvent',
  'DashcamLTEConnectivityEvent',
  'DashcamLTEFirmwareUpdateEvent',
  'DashcamBKAIEventFetched',
  'DashcamBKRecordingSuccess',
  'DashcamBKRecordingFailure',
  'DashcamBKInstructionFailed',
  'DashcamBKFleetInfo',
  'DashcamBKInstructionStatus',
  'DashcamBKPluginStatus',
  'DashcamFrameKmCleanupSuccess',
  'DashcamSanitisedFrameKms',
  'DashcamFrameKmCleanupFailure',
  'DashcamPluginUpdateSuccess',
  'DashcamPluginConfigUpdated',
  'DashcamPipelineMetrics',
  'DashcamMapAiStarted',
  'DashcamMapAiShutdown',
  'DashcamUnsyncFramesDetected',
  'DashcamVideoEnabled',
  'DashcamLTEUsage',
  'DashcamLTEUsageOverflow',
  'DashcamMapAiKilled',
  'DashcamWifiClientResetError',
  'DashcamProxyMetrics',
  'DashcamObjDetectionConfidenceStats',
]);

async function readLastProcessMetrics(
  logFilePath: string,
): Promise<Record<string, any>> {
  try {
    await access(logFilePath, constants.F_OK); // Check if file exists
  } catch {
    // File doesn't exist, return empty data
    console.error(`Log file not found: ${logFilePath}`);
    return {
      cpu_usage: {},
      memory_usage: {},
      cpu_ticks: {},
      memory_rss: {},
      vmrss_kb: {},
      vmswap_kb: {},
    };
  }

  const stream = createReadStream(logFilePath, { encoding: 'utf-8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  const lines: string[] = [];
  const MAX_LINES = 20; // Read only the last 100 lines

  for await (const line of rl) {
    lines.push(line);
    if (lines.length > MAX_LINES) {
      lines.shift(); // Keep only the last MAX_LINES
    }
  }

  lines.reverse(); // Reverse for processing
  const cpuUsage: Record<string, number> = {};
  const memoryUsage: Record<string, number> = {};
  const cpuTicks: Record<string, number> = {};
  const memoryRss: Record<string, number> = {};
  const vmrssKb: Record<string, number> = {};
  const vmswapKb: Record<string, number> = {};
  const seenProcesses = new Set<string>();

  for (const line of lines) {
    if (
      line.startsWith(
        'timestamp,pid,process_name,cpu_percent,memory_percent,cpu_ticks,memory_rss',
      )
    ) {
      break; // Stop at header row
    }

    const parts = line.split(',');
    if (parts.length !== 9) continue;

    const [
      timestamp,
      pid,
      process_name,
      cpu_percent,
      memory_percent,
      cpu_tick_part,
      memory_rss_part,
      vmrss_kb_part,
      vmswap_kb_part,
    ] = parts;
    // replace . and - with _ to avoid issues with JSON keys
    const process_name_key = process_name.replace(/\.|-/g, '_');

    if (seenProcesses.has(process_name_key)) {
      break; // Stop if process name repeats
    }

    cpuUsage[process_name_key] = parseFloat(cpu_percent);
    memoryUsage[process_name_key] = parseFloat(memory_percent);
    cpuTicks[process_name_key] = parseFloat(cpu_tick_part);
    memoryRss[process_name_key] = parseFloat(memory_rss_part);
    vmrssKb[process_name_key] = parseFloat(vmrss_kb_part);
    vmswapKb[process_name_key] = parseFloat(vmswap_kb_part);

    seenProcesses.add(process_name_key);
  }

  return {
    cpu_usage: cpuUsage,
    memory_usage: memoryUsage,
    cpu_ticks: cpuTicks,
    memory_rss: memoryRss,
    vmrss_kb: vmrssKb,
    vmswap_kb: vmswapKb,
  };
}

export class InstrumentationClass {
  public async add(record: InstrumentationData) {
    if (!VALID_DASHCAM_EVENTS.has(record.event)) {
      console.log('Invalid event name: ' + record.event);
      return;
    }

    try {
      getCpuLoad(async (cpuLoad: number) => {
        const logFilePath = CPU_MEM_LOG_PATH;

        const newJson = await readLastProcessMetrics(logFilePath);
        const existingJson = JSON.parse(record.message || '{}');
        const combinedJson = { ...existingJson, ...newJson };

        const insertSQL = `
          INSERT INTO instrumentation (
            timestamp, firmware_version, session, event,
            time_from_boot, size, cpu_load, message, sent
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
        `;

        const params = [
          getLatestGnssTime() || Date.now(),
          API_VERSION,
          getSessionId(),
          record.event,
          getTimeFromBoot(),
          record.size || 0,
          cpuLoad,
          JSON.stringify(combinedJson),
        ];

        try {
          await runAsync(insertSQL, params);
          console.info(`Event logged: ${record.event}`);
        } catch (error) {
          console.error('Failed to insert instrumentation record:', error);
        }
      });
    } catch (error) {
      console.error('Failed to get CPU load:', error);
    }
  }

  public async getEvents(limit = 30000): Promise<any[]> {
    try {
      const selectSQL = `
        SELECT
          id,
          timestamp,
          firmware_version,
          session,
          event,
          time_from_boot,
          size,
          cpu_load,
          message
        FROM instrumentation
        WHERE sent = 0
        ORDER BY timestamp ASC
        LIMIT ?
      `;

      const rows = (await getAsync(selectSQL, [limit])) as any[];
      return rows;
    } catch (error) {
      console.error('Failed to fetch instrumentation events:', error);
      return [];
    }
  }

  public async markAsSent(eventIds: number[]) {
    if (!eventIds.length) return;

    try {
      // Splitting into chunks to avoid too many parameters in one query
      const chunkSize = 100;
      const chunks = [];
      for (let i = 0; i < eventIds.length; i += chunkSize) {
        chunks.push(eventIds.slice(i, i + chunkSize));
      }

      for (const chunk of chunks) {
        const placeholders = chunk.map(() => '?').join(',');
        const updateSQL = `
          UPDATE instrumentation
          SET sent = 1
          WHERE id IN (${placeholders})
        `;

        await runAsync(updateSQL, chunk);
      }

      await runAsync('DELETE FROM instrumentation WHERE sent = 1');
    } catch (error) {
      console.error('Failed to mark events as sent:', error);
      throw error;
    }
  }
}

export const Instrumentation = new InstrumentationClass();

export const getGnssDopKpi = (gnssArray: GnssRecord[]): GnssDopKpi => {
  const dopKpi: DopKpi = {
    min: 99,
    max: 99,
    mean: 99,
    median: 99,
    sum: 99,
    count: 0,
  };
  const ephKpi: DopKpi = {
    min: 999,
    max: 999,
    mean: 999,
    median: 999,
    sum: 999,
    count: 0,
  };
  const gnssKpi: GnssDopKpi = {
    xdop: { ...dopKpi },
    ydop: { ...dopKpi },
    pdop: { ...dopKpi },
    hdop: { ...dopKpi },
    vdop: { ...dopKpi },
    tdop: { ...dopKpi },
    gdop: { ...dopKpi },
    rf_jam_ind: { ...dopKpi },
    cno: { ...dopKpi },
    eph: { ...ephKpi },
  };

  const getMedian = (arr: number[]) => {
    // CAREFUL: ASSUMPTION THAT ARRAY IS SORTED ALREADY
    const midpoint = Math.floor(arr.length / 2); // 2.
    const median =
      arr.length % 2 === 1
        ? arr[midpoint]
        : (arr[midpoint - 1] + arr[midpoint]) / 2;
    return median;
  };

  try {
    if (gnssArray.length) {
      const dopKeys = [
        'xdop',
        'ydop',
        'pdop',
        'hdop',
        'vdop',
        'tdop',
        'gdop',
        'rf_jam_ind',
        'eph',
        'cno',
      ];
      for (const key of dopKeys) {
        let dop = [];
        if (key !== 'eph') {
          dop = gnssArray.map(d => d?.[key as keyof Dilution] || 99);
        } else {
          dop = gnssArray.map(g => g?.eph || 999);
        }
        if (dop.length) {
          dop = dop.sort((a: number, b: number) => a - b);
          const min = dop[0];
          const max = dop[dop.length - 1];
          const median = getMedian(dop);
          const sum = dop.reduce((a, b) => a + b, 0);
          const count = dop.length;

          gnssKpi[key as keyof GnssDopKpi] = {
            min,
            max,
            median,
            sum: Number(Number(sum).toFixed(2)),
            count,
            mean: Number(Number(sum / count).toFixed(2)),
          };
        }
      }
    }
  } catch (e: unknown) {
    console.log('Error parsing DOP data');
  }
  return gnssKpi;
};

// json=$(du -b /data/recording | awk 'NR>1{printf(",")} {printf "\"%s\":%s", $2, $1}' | tr -d '\n') && echo "[21.07.2023 19:05.30.733] [INFO]|1695755621293|3.1.1|oBOaOazSm|DashcamLog|3061631|234|0|{$json}|1" >> /var/log/odc-api.log

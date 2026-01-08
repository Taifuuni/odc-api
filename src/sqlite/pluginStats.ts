// Read plugin stats for specified plugin name and year,month,day

import { getAsync, getDb, runAsync } from 'sqlite';

export enum StatName {
  API_USAGE = 'api_usage',
}

interface ApiUsageCounts {
  [apiName: string]: {
    [status: number]: {
      count: number;
    };
  };
}

export interface PluginStats {
  pluginName: string;
  statName: StatName;
  startTs: number;
  endTs: number;
  message: ApiUsageCounts;
}

const DAYS_MS = 24 * 60 * 60 * 1000;

export const updateApiCount = (
  pluginStats: PluginStats,
  apiName: string,
  status: number,
  count: number,
) => {
  pluginStats.message[apiName] ??= {};
  pluginStats.message[apiName][status] ??= { count: 0 };
  pluginStats.message[apiName][status].count += count;
};

const getApiUsageForDay = async (
  pluginName: string,
  day: Date,
): Promise<PluginStats | null> => {
  // Query for time range for all of the current day utc
  const startOfDay = new Date(day);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(day);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const startTs = startOfDay.getTime();
  const endTs = endOfDay.getTime();

  const db = await getDb();
  const rows = (await getAsync(
    `SELECT message 
         FROM plugin_stats 
         WHERE plugin = ? 
           AND stat_name = ?
           AND start_ts >= ?
           AND start_ts <= ?
        `, // If end_ts goes into the next day, we still include it
    [pluginName, StatName.API_USAGE, startTs, endTs],
    db,
  )) as Array<{ message: string }>;

  if (!rows || rows.length === 0) {
    console.log(
      `No plugin stats found for ${pluginName} on ${day.toISOString()}`,
    );
    return null;
  }

  console.log(
    `Found ${rows.length} plugin stats for ${pluginName} on ${day.toISOString()}`,
  );

  const apiUsageCounts = rows.map(
    row => JSON.parse(row.message) as ApiUsageCounts,
  );
  const stats: PluginStats = {
    pluginName,
    statName: StatName.API_USAGE,
    startTs: startTs,
    endTs: endTs,
    message: {},
  };
  for (const apiUsageCount of apiUsageCounts) {
    for (const apiName in apiUsageCount) {
      for (const status in apiUsageCount[apiName]) {
        if (isNaN(Number(status))) {
          continue;
        }
        updateApiCount(
          stats,
          apiName,
          Number(status),
          apiUsageCount[apiName][status].count,
        );
      }
    }
  }
  return stats;
};

export const getApiUsageForLastNDays = async (
  pluginName: string,
  startDate: Date,
  days: number,
): Promise<PluginStats[]> => {
  const today = new Date(startDate).setUTCHours(0, 0, 0, 0);
  const statsForNDays: PluginStats[] = [];
  for (let i = 0; i < days; i++) {
    const dayTimestamp = today - i * DAYS_MS; // Subtract days in milliseconds
    const dailyStats = await getApiUsageForDay(
      pluginName,
      new Date(dayTimestamp),
    );
    if (dailyStats) {
      statsForNDays.push(dailyStats);
    }
  }
  return statsForNDays;
};

export const purgeApiUsageStatsOlderThanNDays = async (
  today: Date,
  daysBack: number, // integer
) => {
  // Guarantee we either delete all of a day or none
  const todayMidnight = new Date(today).setUTCHours(0, 0, 0, 0);
  const cutoffPointForPurge = todayMidnight - daysBack * DAYS_MS;

  const db = await getDb();
  await runAsync(
    `DELETE FROM plugin_stats 
         WHERE stat_name = ?
           AND start_ts < ?`,
    [StatName.API_USAGE, cutoffPointForPurge],
    db,
  );
};

export const addPluginStat = async (pluginStats: PluginStats) => {
  const db = await getDb();

  const message = JSON.stringify(pluginStats.message);
  await runAsync(
    `INSERT INTO plugin_stats (plugin, stat_name, start_ts, end_ts, message)
         VALUES (?, ?, ?, ?, ?)`,
    [
      pluginStats.pluginName,
      pluginStats.statName,
      pluginStats.startTs,
      pluginStats.endTs,
      message,
    ],
    db,
  );
};

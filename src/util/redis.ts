// Interface for interacting with Redis

import { createClient } from 'redis';

// All keys are recorded in
// https://www.notion.so/IPC-Over-redis-WIP-1984aae4836080d1813ff4884d260015
export enum RedisLTEKeys {
  OPERATOR = 'LTE_INIT_OPERATOR',
  APN = 'LTE_INIT_APN',
  PROTOCOL = 'LTE_INIT_PROTOCOL',
  PIN_STATUS = 'LTE_INIT_PIN_STATUS',
  ICCID = 'LTE_INIT_ICCID',
  IMEISV = 'LTE_INIT_IMEISV',
  IMEI = 'LTE_INIT_IMEI',
  LTE_HEALTHY = 'LTE_INIT_LTE_HEALTHY',
}

// Defaults to localhost with port 6379
const client = createClient();

client.on('error', err => {
  console.error('Error from Redis:', err);
});

client.on('connect', () => {
  console.log('Connected to Redis');
});

client.on('end', () => {
  console.log('Disconnected from Redis');
});

export const connectToRedisServer = async (): Promise<void> => {
  await client.connect();
};

// Returns null if not set
export const getValueFromRedis = async (
  key: string,
): Promise<string | null> => {
  return await client.get(key);
};

export const setValueOnRedis = async (
  key: string,
  value: string,
): Promise<void> => {
  await client.set(key, value);
};

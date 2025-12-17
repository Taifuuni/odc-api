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

export enum RedisExternalModelKeys {
  REDIS_KEY_READY = 'EXTERNAL_MODEL_CLASSIFIER_READY',
  REDIS_KEY_INPUT_QUEUE = 'EXTERNAL_MODEL_INPUT_QUEUE',
  REDIS_KEY_OUTPUT_QUEUE = 'EXTERNAL_MODEL_OUTPUT_QUEUE',
}

export enum RedisMapAIKeys {
  READY = 'MAP_AI_READY',
}

export enum RedisFrameCountKeys {
  RGB = 'FRAME_COUNT_RGB',
  LEFT = 'FRAME_COUNT_LEFT',
  RIGHT = 'FRAME_COUNT_RIGHT',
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

export const delValueFromRedis = async (key: string): Promise<void> => {
  await client.del(key);
};

export const lpushToQueue = async (
  queueName: string,
  value: string,
): Promise<number> => {
  return await client.lPush(queueName, value);
};

export const brpopFromQueue = async (
  queueName: string,
  timeoutSeconds: number,
): Promise<[string, string] | null> => {
  const result = await client.brPop(queueName, timeoutSeconds);
  if (!result) return null;
  return [result.key, result.element];
};

export const clearAllRedisLTEKeys = async (): Promise<void> => {
  const keys = Object.values(RedisLTEKeys);
  for (const key of keys) {
    await delValueFromRedis(key);
  }
};

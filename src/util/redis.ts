// Interface for interacting with Redis

import { createClient } from 'redis';

// Defaults to localhost with port 6379
const client = createClient();

client.on('error', (err) => {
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
}

// Returns null if not set
export const getValueFromRedis = async (key: string): Promise<string | null> => {
  return await client.get(key);
};

export const setValueOnRedis = async (key: string, value: string): Promise<void> => {
  await client.set(key, value);
};
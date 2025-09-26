import { CMD } from 'config';
import { getAsync, runAsync } from 'sqlite';
import { PrivateSystemConfig } from 'types/motionModel';
import { promiseExec } from 'util/common';

import crypto from 'crypto';
import { getDeviceInfo } from 'services/deviceInfo';

// Basic obfuscation using AES-256-CBC
// Note: DO NOT use this for highly sensitive data. This is just to prevent casual snooping.
const obfuscateText = (text: string, serial: string): string => {
  // Derive a 32-byte key from the serial
  const key: Buffer = crypto.createHash('sha256').update(serial).digest();
  const iv: Buffer = crypto.randomBytes(16); // Random IV for each encryption

  const cipher = crypto.createCipheriv(
    'aes-256-cbc',
    key as Uint8Array,
    iv as Uint8Array,
  );
  const encrypted = Buffer.concat([
    cipher.update(text, 'utf8') as Uint8Array,
    cipher.final() as Uint8Array,
  ]);

  // Prepend IV to the encrypted data so we can decrypt later
  return Buffer.concat([iv as Uint8Array, encrypted as Uint8Array]).toString(
    'base64',
  );
};

const deObfuscateText = (encrypted: string, serial: string): string => {
  const data = Buffer.from(encrypted, 'base64');
  const iv = data.slice(0, 16);
  const encryptedText = data.slice(16);

  const key = crypto.createHash('sha256').update(serial).digest();
  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    key as Uint8Array,
    iv as Uint8Array,
  );
  const decrypted = Buffer.concat([
    decipher.update(encryptedText as Uint8Array) as Uint8Array,
    decipher.final() as Uint8Array,
  ]);

  return decrypted.toString('utf8');
};

// Config that is not exposed in the /getConfig endpoint
// No caching or default values for simplicity
export const getPrivateConfig = async (key: string | string[]) => {
  const selectSQL = `SELECT value FROM privateConfig WHERE key = ?`;

  try {
    const rows = (await getAsync(selectSQL, [key])) as { value: string }[];

    // Return the value for the single key
    if (rows[0]?.value) {
      const serial = getDeviceInfo().serial;
      const value = deObfuscateText(rows[0].value, serial);
      // console.log(`Deobfuscated private config for ${key}:`, value);
      // Parse the JSON value
      return JSON.parse(value);
    }

    console.log(`No value found for private config key: ${key}`);
    return undefined; // Handle missing value
  } catch (error) {
    console.error('Error during retrieving from private config table:', error);
    return undefined;
  }
};

export const updatePrivateConfig = async (configItems: PrivateSystemConfig) => {
  let insertSQL = `INSERT OR REPLACE INTO privateConfig (key, value) VALUES `;

  const valueTuples = [];
  const queryParams = [];

  for (const key of Object.keys(configItems)) {
    valueTuples.push(`(?, ?)`);
    const serial = getDeviceInfo().serial;
    const obfuscatedValue = obfuscateText(
      JSON.stringify(configItems[key as keyof PrivateSystemConfig]),
      serial,
    );
    queryParams.push(key, obfuscatedValue);
  }
  insertSQL += valueTuples.join(', ');

  try {
    await runAsync(insertSQL, queryParams);
  } catch (error) {
    console.error(
      'Error during bulk inserting/updating private config table:',
      error,
    );
  }
};

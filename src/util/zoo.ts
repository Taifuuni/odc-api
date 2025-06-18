import { fileExists } from 'util/index';
import { promises as fs } from 'fs';

export const getVersionFromZooHash = async (
  filePath: string,
): Promise<string | null> => {
  try {
    const exists = await fileExists(filePath);
    if (!exists) return null;
    return JSON.parse(await fs.readFile(filePath, 'utf-8')).version;
  } catch (err) {
    console.error(`Failed to read or parse file at ${filePath}:`, err);
    return null;
  }
};

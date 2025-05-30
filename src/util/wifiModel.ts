import fs from 'fs/promises';

// Wi-Fi only models contain this file with the content 'none'.
// LTE models do not have this file
export const DEVICE_LTE_CAPABILITY_FILE = '/data/lte_name';

export const isWifiDevice = async () => {
  let contents = '';
  try {
    contents = await fs.readFile(DEVICE_LTE_CAPABILITY_FILE, 'utf8');
  } catch (err) {
    // If the file does not exist, we assume it's an LTE device
  }

  return contents.trim() === 'none';
};

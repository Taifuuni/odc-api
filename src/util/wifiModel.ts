import { execSync } from 'child_process';
import { CMD } from 'config/bee';

export const isWifiDevice = async () => {
  try {
    const lteNameFileContent = await execSync(CMD.WIFI_CHECK);
    console.log("/data/lte_name content: ", lteNameFileContent);
    const isWifiDevice = lteNameFileContent.toString().trim() === 'none';
    console.log('Is wifi device:', isWifiDevice);
    return isWifiDevice;
  } catch (err) {
    console.log('Error in function isWifiDevice', err);
    return false;
  }
};

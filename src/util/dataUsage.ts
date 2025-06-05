import { runCommand } from './';

export const getLteDataUsageHourly = async () => {
  try {
    //Returns the data usage for the last 24 hours ref: https://humdi.net/vnstat/
    const usage = await runCommand('vnstat --json h wwan0');
    return JSON.parse(usage);
  } catch (e: any) {
    console.log('Error in function getLteDataUsageHourly', e);
  }
};

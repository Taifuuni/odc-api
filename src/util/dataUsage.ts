import { runCommand } from './';
import { Instrumentation } from './instrumentation';
import { LTE_INTERFACE_NAME } from './lte';

const OVERFLOW_THRESHOLD = 4 * 1024 * 1024 * 1024; // 4 GB
const OVERFLOW_INSTRUMENTATION_INTERVAL = 1000 * 60 * 30; // 30 minutes

let timeSinceLastOverflowInstrumentation =
  Date.now() - OVERFLOW_INSTRUMENTATION_INTERVAL; // Initialize to allow immediate instrumentation

export const getLteDataUsageHourly = async () => {
  try {
    //Returns the data usage for the last 24 hours ref: https://humdi.net/vnstat/
    const usage = await runCommand(`vnstat --json h ${LTE_INTERFACE_NAME}`);
    const usageData = JSON.parse(usage);

    if (
      usageData?.interfaces?.length > 0 &&
      usageData.interfaces[0]?.traffic?.hour?.length > 0
    ) {
      const overflowedHours = [];

      // Fix overflows
      for (const hour of usageData.interfaces[0].traffic.hour) {
        let offsetRx = 0;
        let offsetTx = 0;

        if (hour.rx >= OVERFLOW_THRESHOLD) {
          offsetRx = OVERFLOW_THRESHOLD;
        }
        if (hour.tx >= OVERFLOW_THRESHOLD) {
          offsetTx = OVERFLOW_THRESHOLD;
        }

        if (offsetRx > 0 || offsetTx > 0) {
          overflowedHours.push({
            id: hour.id,
            date: hour.date,
            time: hour.time,
            rx: hour.rx,
            tx: hour.tx,
          });
        }

        hour.rx -= offsetRx;
        hour.tx -= offsetTx;
      }

      // Send instrumentation if there are overflowed hours
      if (
        overflowedHours.length > 0 &&
        Date.now() - timeSinceLastOverflowInstrumentation >
          OVERFLOW_INSTRUMENTATION_INTERVAL
      ) {
        timeSinceLastOverflowInstrumentation = Date.now();
        Instrumentation.add({
          event: 'DashcamLTEUsageOverflow',
          message: JSON.stringify({
            overflowedHours,
          }),
        });
      }
    }

    return usageData;
  } catch (e: any) {
    console.log('Error in function getLteDataUsageHourly', e);
  }
};

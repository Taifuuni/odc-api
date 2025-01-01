import geoTz from 'geo-tz';
import { DateTime } from 'luxon';

export const getLocalDateTime = (lat: number, lon: number) => {
  try {
    const timeZone = geoTz.find(lat, lon)[0];
    const localTime = DateTime.now().setZone(timeZone);
    return localTime.toString();
  } catch (e) {
    console.error('Failed to find timezone, using system default time:', e);
    return DateTime.now().toString();
  }
};

export const getMondayOfWeek = (isoDateString: string) => {
  const date = new Date(isoDateString);
  const dayOfWeek = date.getDay();
  const daysToSubtract = (dayOfWeek + 6) % 7;
  date.setDate(date.getDate() - daysToSubtract);
  return date.toISOString().split('T')[0];
};

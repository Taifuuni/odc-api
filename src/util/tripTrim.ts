import { callHmApi } from './api';

export const getTripTrimServerConfig = async () => {
  const response = await callHmApi('/companion/globalconfig', {
    method: 'GET',
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch trip trim from server status: ${response.status}, statusText: ${response.statusText}`,
    );
  }
  const data: any = await response.json();
  return data?.defaultTripTrimDistanceInMeters;
};

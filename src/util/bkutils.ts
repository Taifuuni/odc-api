import { FrameKmUploadMode } from 'types/motionModel';
import fetch from 'node-fetch';

const BK_PLUGIN_ADDRESS = 'http://127.0.0.1:8000';

export const WAS_BK_AUTO_ENABLED_CONFIG_KEY = 'wasBKAutoEnabled';
export const USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY = 'userDisabledBK';

export const sendUploadModeToBK = async (
  uploadMode: FrameKmUploadMode,
): Promise<boolean> => {
  const MAX_RETRIES_TO_SEND_UPLOAD_MODE_TO_BK = 10;
  const RETRY_DELAY_MS_TO_SEND_UPLOAD_MODE_TO_BK = 1000;
  for (
    let attempt = 1;
    attempt <= MAX_RETRIES_TO_SEND_UPLOAD_MODE_TO_BK;
    attempt++
  ) {
    try {
      const result = await fetch(
        `${BK_PLUGIN_ADDRESS}/settings/dataUploadMode`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uploadMode }),
        },
      );

      if (result.ok) {
        return true;
      }

      console.error(
        `Attempt ${attempt}/${MAX_RETRIES_TO_SEND_UPLOAD_MODE_TO_BK} failed:`,
        result.statusText,
      );
    } catch (e) {
      console.error(
        `Attempt ${attempt}/${MAX_RETRIES_TO_SEND_UPLOAD_MODE_TO_BK} threw error:`,
        e,
      );
    }

    if (attempt < MAX_RETRIES_TO_SEND_UPLOAD_MODE_TO_BK) {
      await new Promise(resolve =>
        setTimeout(resolve, RETRY_DELAY_MS_TO_SEND_UPLOAD_MODE_TO_BK),
      );
    }
  }

  console.error('Failed to send upload mode to BK after 10 retries');
  return false;
};

export const getFleetId = async () => {
  const result = await fetch(`${BK_PLUGIN_ADDRESS}/info`, {
    method: 'GET',
  });
  if (!result.ok) {
    console.error('Error fetching fleetId:', result.statusText);
    return;
  }

  return result.json() as Promise<{ fleetId: string | null }>;
};

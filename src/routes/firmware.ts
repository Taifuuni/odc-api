import { Router } from 'express';
import { restartCamera } from 'services/heartBeat';
import { exec } from 'child_process';
import FirmwareManager from 'util/firmware';
const router = Router();

const firmwareManager = FirmwareManager.getInstance();

router.post('/install', async (req, res) => {
  const firmwareFile = req?.body?.fileName || '';
  if (!firmwareFile) {
    return res.json({
      error: 'No firmware file provided',
    });
  }
  console.log('Firmware file provided', firmwareFile);
  const resp = firmwareManager.installFirmware(firmwareFile);
  res.json(resp);
});

router.get('/progress', async (req, res) => {
  res.json(firmwareManager.getProgress());
});

router.post('/complete', async (req, res) => {
  exec('reboot'); // Restart the dashcam to apply the new firmware
  res.json({});
});

export default router;

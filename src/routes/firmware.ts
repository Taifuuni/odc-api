import { Router } from 'express';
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

export default router;

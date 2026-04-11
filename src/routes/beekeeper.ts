import { Router, Request, Response } from 'express';
import { getUserInfo } from 'services/getFrameKmsService';
import { getConfig } from 'sqlite/config';
import {
  USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY,
  WAS_BK_AUTO_ENABLED_CONFIG_KEY,
} from 'util/bkutils';
import { setInfoEndpointWasUsed } from 'util/framekm';
import { isBkForAllEnabled } from 'services/autoEnableBk';

const router = Router();

router.get('/info', async (req: Request, res: Response) => {
  setInfoEndpointWasUsed(true);
  const userInfo = JSON.parse((await getUserInfo()) || '{}');
  const cookie = userInfo.cookie;
  if (cookie) {
    res.header('Set-Cookie', `${cookie};`);
  }
  res.json({ user: userInfo?.sessionResponse });
});

router.get('/walletAddress', async (req: Request, res: Response) => {
  const userInfo = JSON.parse((await getUserInfo()) || '{}');
  res.json({ walletAddress: userInfo?.walletAddress ?? '' });
});

router.get('/autoEnableState', async (req: Request, res: Response) => {
  // Master flag gate: if BK-for-all is off, the plugin-side auto-register
  // flow must stay dormant regardless of on-device state. Country gating is
  // enforced inside AutoEnableBkService by refusing to set wasBKAutoEnabled
  // outside consent countries, so we don't need to re-check the polygon here.
  if (!isBkForAllEnabled()) {
    res.json({ autoEnableState: false });
    return;
  }
  const wasBKAutoEnabled =
    (await getConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY)) ?? false;
  const userDisabledBK = await getConfig(
    USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY,
  );
  res.json({ autoEnableState: wasBKAutoEnabled === true && !userDisabledBK });
});

export default router;

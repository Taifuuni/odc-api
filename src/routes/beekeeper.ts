import { Router, Request, Response } from 'express';
import { getUserInfo } from 'services/getFrameKmsService';
import { setInfoEndpointWasUsed } from 'util/framekm';

const router = Router();

router.get('/info', async (req: Request, res: Response) => {
    setInfoEndpointWasUsed(true);
    const userInfo = JSON.parse(await getUserInfo() || '{}')
    const cookie = userInfo.cookie;
    if (cookie) {
        res.header('Set-Cookie', `connect.sid=${cookie}; SameSite=None;`);
    }
    res.json({user: userInfo?.sessionResponse});
});

export default router;

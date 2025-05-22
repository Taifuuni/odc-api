// LTE config and debug routes

import { Router, Request, Response } from 'express';
import { promiseExec } from 'util/lte';

const router = Router();


router.get('/resetInterfaceConfig', async (req: Request, res: Response) => {
    try {
        await promiseExec('systemctl stop lte');
        await promiseExec('rm -f /data/lte_mode');
        await promiseExec('systemctl restart lte');
    } catch (error) {
        console.error('Error resetting LTE interface config:', error);
        return res.status(500).json({ error: 'Error resetting LTE interface config.' });
    }
    res.status(200).json({ message: 'LTE interface config reset successfully.' });
});

export default router;
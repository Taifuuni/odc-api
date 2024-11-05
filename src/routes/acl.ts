import { Request, Response, Router } from 'express';
import { exec } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { promisify } from 'util';
import { ACL_FILES_PATH } from 'config';
const router = Router();

const asyncExec = promisify(exec);
const ACL_FILE = '/acl.data';
const FULL_ACL_FILE_PATH = ACL_FILES_PATH + ACL_FILE;

router.post('/load', async (req: Request, res: Response) => {
  try {
    if (!existsSync(FULL_ACL_FILE_PATH)) {
      res.json({ status: false });
    } else {
      const fleetName = req.body?.fleetName;
      const acl = readFileSync(FULL_ACL_FILE_PATH, { encoding: 'utf-8' });
      const aclJson = JSON.parse(acl);
      if (aclJson && aclJson?.fleetName && fleetName === aclJson?.fleetName) {
        res.json({ status: true });
      } else {
        res.json({ status: false });
      }
    }
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.get('/clear', async (req: Request, res: Response) => {
  try {
    await asyncExec(
      `rm -rf ${FULL_ACL_FILE_PATH}`,
    );
    res.json({ output: 'cleared' });
  } catch (error: unknown) {
    res.json({ error });
  }
});

router.post('/store', (req: Request, res: Response) => {
  try {
    writeFileSync(`${FULL_ACL_FILE_PATH}`, JSON.stringify(req.body?.acl), {
      encoding: 'utf-8',
    });
    res.json({ output: 'stored' });
  } catch (error: unknown) {
    res.json({ error });
  }
});

export default router;

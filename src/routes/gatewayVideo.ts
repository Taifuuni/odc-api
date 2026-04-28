import { Router } from 'express';
import { existsSync } from 'fs';
import path from 'path';
import {
  addGatewayVideo,
  getAllGatewayVideos,
  getPendingGatewayVideos,
  updateGatewayVideoStatus,
  deleteGatewayVideo,
  isValidStatus,
  GatewayVideoStatus,
} from 'sqlite/gatewayVideo';
import { getHash } from 'util/index';

const router = Router();

router.post('/add', async (req, res) => {
  const { name, uploadUrl, filePath, headers } = req.body;

  try {
    if (!uploadUrl || !filePath) {
      return res
        .status(400)
        .send({ error: 'name, uploadUrl, and filePath are required' });
    }

    const isValidFile = existsSync(filePath);
    if (!isValidFile) {
      return res.status(400).send({ error: 'File does not exist' });
    }

    const fileName = path.basename(filePath, path.extname(filePath));

    const hashedFile = await getHash(filePath);
    const entry = await addGatewayVideo(
      name ?? fileName,
      uploadUrl,
      filePath,
      hashedFile,
      headers,
    );
    res.send(entry);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.get('/getPending', async (req, res) => {
  try {
    const since = req.query.since
      ? parseInt(req.query.since as string, 10)
      : undefined;
    const rows = await getPendingGatewayVideos(since);
    res.send(rows);
  } catch (error) {
    console.log('getPendingGatewayVideos error', error);
    res.status(500).send({ error });
  }
});

router.get('/getAll', async (req, res) => {
  try {
    const since = req.query.since
      ? parseInt(req.query.since as string, 10)
      : undefined;
    const status = req.query.status as string | undefined;
    const rows = await getAllGatewayVideos(since, status);
    res.send(rows);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.put('/updateStatus', async (req, res) => {
  const { id, status } = req.body;

  try {
    if (id === undefined || !status) {
      return res.status(400).send({ error: 'id and status are required' });
    }

    if (!isValidStatus(status)) {
      return res.status(400).send({
        error: 'status must be one of: pending, uploading, uploaded, failed',
      });
    }

    const entry = await updateGatewayVideoStatus(
      id,
      status as GatewayVideoStatus,
    );
    if (!entry) {
      return res.status(404).send({ error: 'Video entry not found' });
    }

    res.send(entry);
  } catch (error) {
    res.status(500).send({ error });
  }
});

router.delete('/delete', async (req, res) => {
  const { id } = req.query;

  try {
    if (!id) {
      return res.status(400).send({ error: 'id is required' });
    }

    const result = await deleteGatewayVideo(parseInt(id as string, 10));
    if (!result.deleted) {
      return res.status(404).send({ error: 'Video entry not found' });
    }

    res.send(result);
  } catch (error) {
    res.status(500).send({ error });
  }
});

export default router;

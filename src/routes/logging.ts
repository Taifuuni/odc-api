import { PUBLIC_FOLDER } from 'config';
import { Router } from 'express';
import { glob } from 'glob';
import { uploadFilesOnDemand, UploadRequest } from '../util/fileUpload';

const router = Router();

const PRIORITY_ORDER = [
  'odc-api',
  'map-ai',
  'model-zoo',
  'redis-handler',
  'lte-status',
  'video-capture-plugin',
];

router.get('/files', async (req, res) => {
  let files = await glob('*.log*', { cwd: PUBLIC_FOLDER });

  // Filter out unwanted files
  files = files.filter(
    (f: string) =>
      !f.includes('video-cache') &&
      !f.includes('usb-video-recorder') &&
      !f.endsWith('.gz'),
  );

  // Group files by suffix
  const logFiles: string[] = [];
  const log1Files: string[] = [];
  const log2Files: string[] = [];

  for (const file of files) {
    if (file.endsWith('.log.2')) {
      log2Files.push(file);
    } else if (file.endsWith('.log.1')) {
      log1Files.push(file);
    } else if (file.endsWith('.log')) {
      logFiles.push(file);
    }
  }

  // Custom sort for each group
  const customSort = (a: string, b: string): number => {
    const aPrefix = a.split('.')[0];
    const bPrefix = b.split('.')[0];

    const aIndex = PRIORITY_ORDER.indexOf(aPrefix);
    const bIndex = PRIORITY_ORDER.indexOf(bPrefix);

    if (aIndex !== -1 && bIndex !== -1) {
      return aIndex - bIndex;
    } else if (aIndex !== -1) {
      return -1;
    } else if (bIndex !== -1) {
      return 1;
    } else {
      return aPrefix.localeCompare(bPrefix);
    }
  };

  logFiles.sort(customSort);
  log1Files.sort(customSort);
  log2Files.sort(customSort);

  const sortedFiles = [...logFiles, ...log1Files, ...log2Files];

  res.json({ files: sortedFiles });
});

/**
 * Request body:
 * {
 *   "logs": ["odc-api", "map-ai"],        // Log file names (without .log extension)
 *   "databases": ["data-logger.v2.0.0"],  // Database names (without .db extension)
 *   "mode": "newest" | "all"              // "newest" = just .log, "all" = includes .log.1, .log.2
 * }                                       // Note: Database files always include .db, .db-wal, .db-shm
 */
router.post('/upload', async (req, res) => {
  try {
    const uploadRequest: UploadRequest = req.body;

    // Validate request
    if (
      !uploadRequest.mode ||
      !['newest', 'all'].includes(uploadRequest.mode)
    ) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or missing mode. Must be "newest" or "all"',
      });
    }

    if (!uploadRequest.logs && !uploadRequest.databases) {
      return res.status(400).json({
        success: false,
        error: 'Must specify at least one of "logs" or "databases"',
      });
    }

    if (uploadRequest.logs && !Array.isArray(uploadRequest.logs)) {
      return res.status(400).json({
        success: false,
        error: '"logs" must be an array of strings',
      });
    }

    if (uploadRequest.databases && !Array.isArray(uploadRequest.databases)) {
      return res.status(400).json({
        success: false,
        error: '"databases" must be an array of strings',
      });
    }

    console.log(
      'Received upload request:',
      JSON.stringify(uploadRequest, null, 2),
    );

    const result = await uploadFilesOnDemand(uploadRequest);

    if (result.success) {
      res.json(result);
    } else {
      res.status(207).json(result); // 207 Multi-Status for partial success
    }
  } catch (error: unknown) {
    console.error('Error in /logging/upload endpoint:', error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  }
});

export default router;

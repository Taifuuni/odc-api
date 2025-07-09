import { PUBLIC_FOLDER } from 'config';
import { Router } from 'express';
import { glob } from 'glob';

const router = Router();

const PRIORITY_ORDER = [
  'odc-api',
  'map-ai',
  'model-zoo',
  'redis-handler',
  'lte-status',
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

  // Concatenate results
  const sortedFiles = [...logFiles, ...log1Files, ...log2Files];

  res.json({ files: sortedFiles });
});

export default router;

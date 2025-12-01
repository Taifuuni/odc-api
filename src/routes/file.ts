/**
 * @module routes/file
 * @description
 * API endpoints to manage files within the plugin cache directory.
 *
 * The available endpoints are:
 * - **POST /**: Create a file in the plugin cache directory.
 * - **DELETE /**: Delete a specified file from the plugin cache directory.
 * - **GET /purge**: Purge (delete all files from) the plugin cache directory.
 *
 * Note: Files can be retrieved as static assets at:
 *   192.168.0.10:5000/public/plugin_cache/<file_name>
 */

import { Router, Request, Response } from 'express';
import fs from 'fs';
import { exec, spawn } from 'child_process';
import path from 'path';
import { readFileSync, readdir, unlink } from 'fs';
import { join } from 'path';
import { deleteAllLandmarks } from 'sqlite/landmarks';
import { PUBLIC_FOLDER } from 'config';
import { promisify } from 'util';

const execAsync = promisify(exec);

const router = Router();

const PLUGIN_CACHE_DIR = '/data/recording/plugin_cache';
const LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB limit

async function getDirectorySize(directory: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    exec(`du -sb ${directory}`, (error, stdout, stderr) => {
      if (error) {
        return reject(error);
      }

      const sizeStr = stdout.split('\t')[0];
      const size = parseInt(sizeStr, 10);
      resolve(size);
    });
  });
}

function getFilePath(fileName: string): string {
  return path.join(PLUGIN_CACHE_DIR, fileName);
}

function isFilePathValid(filePath: string): boolean {
  const absolutePath = path.resolve(filePath);
  return absolutePath.startsWith(path.resolve(PLUGIN_CACHE_DIR));
}

/**
 * POST /file/
 * @description
 * Creates a new file in the plugin cache directory. The file name is provided via the
 * query parameter `name`, and the entire request body is saved as the file content.
 *
 * @param {Request} req - The HTTP request object (expects `req.query.name` and request body).
 * @param {Response} res - The HTTP response object.
 *
 * @returns {void} Responds with a JSON message indicating success or an error message.
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "File created successfully."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Missing name:
 * {
 *   "error": "Query parameter \"name\" is required."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Invalid path:
 * {
 *   "error": "Invalid file name/path."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Size limit:
 * {
 *   "error": "No space left in plugin cache directory."
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Error writing file."
 * }
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    const name = req.query.name as string;
    if (!name) {
      res.status(400).json({ error: 'Query parameter "name" is required.' });
      return;
    }
    const filePath = getFilePath(name);
    if (!isFilePathValid(filePath)) {
      res.status(400).json({ error: 'Invalid file name/path.' });
      return;
    }
    // add directory directory up to filename if doesn't exist
    const dirPath = path.dirname(filePath);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const currentSize = await getDirectorySize(PLUGIN_CACHE_DIR);
    if (currentSize >= LIMIT_BYTES) {
      res
        .status(400)
        .json({ error: 'No space left in plugin cache directory.' });
      return;
    }

    const data = req.body;

    fs.writeFile(filePath, data, { encoding: 'utf8' }, err => {
      if (err) {
        console.error('Error writing file:', err);
        res.status(500).json({ error: 'Error writing file.' });
        return;
      }
      res.status(200).json({ message: 'File created successfully.' });
    });
  } catch (error) {
    res.status(500).json({ error });
  }
});

/**
 * DELETE /file/
 * @description
 * Deletes a file from the plugin cache directory. The file name is specified via the query parameter `name`.
 * Returns an error if the file cannot be found or deleted.
 *
 * @param {Request} req - The HTTP request object (expects `req.query.name`).
 * @param {Response} res - The HTTP response object.
 *
 * @returns {void} Responds with a JSON message indicating successful deletion, or an error message.
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "File deleted successfully."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Missing name:
 * {
 *   "error": "Query parameter \"name\" is required."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Invalid path:
 * {
 *   "error": "Invalid file name/path."
 * }
 *
 * @example
 * // Error response (404 Not Found):
 * {
 *   "error": "File not found or could not be deleted."
 * }
 */
router.delete('/', async (req: Request, res: Response) => {
  const name = req.query.name as string;
  if (!name) {
    res.status(400).json({ error: 'Query parameter "name" is required.' });
    return;
  }
  const filePath = getFilePath(name);
  if (!isFilePathValid(filePath)) {
    res.status(400).json({ error: 'Invalid file name/path.' });
    return;
  }
  fs.unlink(filePath, err => {
    if (err) {
      console.error('Error deleting file:', err);
      res
        .status(404)
        .json({ error: 'File not found or could not be deleted.' });
      return;
    }
    res.status(200).json({ message: 'File deleted successfully.' });
  });
});

/**
 * GET /file/purge
 * @description
 * Purges the plugin cache directory by deleting all files contained within it.
 * Returns a confirmation message upon successful deletion of all files, or an error if the operation fails.
 *
 * @returns {void} Responds with a JSON message indicating whether the purge was successful,
 * or an error message if the operation failed.
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "Plugin cache directory purged successfully."
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Error purging plugin cache directory."
 * }
 */
router.get('/purge', async (req: Request, res: Response) => {
  exec(`rm -rf ${PLUGIN_CACHE_DIR}/*`, (error, stdout, stderr) => {
    if (error) {
      console.error('Error purging plugin cache directory:', error);
      return res
        .status(500)
        .json({ error: 'Error purging plugin cache directory.' });
    }
    res
      .status(200)
      .json({ message: 'Plugin cache directory purged successfully.' });
  });
});

/**
 * GET /file/exists
 * @description
 * Checks whether a file exists in the plugin cache directory. The file name is specified
 * via the query parameter `name`. Returns a JSON object indicating the file existence.
 *
 * @param {Request} req - The HTTP request object (expects `req.query.name`).
 * @param {Response} res - The HTTP response object.
 *
 * @returns {void} Responds with a JSON object { exists: boolean }.
 *
 * @example
 * // Success response (200 OK) - File exists:
 * {
 *   "exists": true
 * }
 *
 * @example
 * // Success response (200 OK) - File does not exist:
 * {
 *   "exists": false
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Missing name:
 * {
 *   "error": "Query parameter \"name\" is required."
 * }
 *
 * @example
 * // Error response (400 Bad Request) - Invalid path:
 * {
 *   "error": "Invalid file name/path."
 * }
 */
router.get('/exists', (req: Request, res: Response) => {
  const name = req.query.name as string;
  if (!name) {
    res.status(400).json({ error: 'Query parameter "name" is required.' });
    return;
  }
  const filePath = getFilePath(name);
  if (!isFilePathValid(filePath)) {
    res.status(400).json({ error: 'Invalid file name/path.' });
    return;
  }
  const exists = fs.existsSync(filePath);
  res.json({ exists });
});

/**
 * GET /file/list
 * @description
 * Retrieves the list of all files within the plugin cache directory.
 * Returns an array containing the relative names of the files found.
 *
 * @param {Request} req - The HTTP request object.
 * @param {Response} res - The HTTP response object.
 *
 * @returns {void} Responds with a JSON object { files: string[] } containing file names, or an error message.
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "files": ["file1.txt", "subdir/file2.txt"]
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Unable to read plugin cache directory."
 * }
 */
router.get('/list', (req: Request, res: Response) => {
  try {
    // Helper function to recursively list files from a directory.
    function listFilesRecursively(dir: string): string[] {
      let results: string[] = [];
      const list = fs.readdirSync(dir);
      list.forEach(file => {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
          results = results.concat(listFilesRecursively(filePath));
        } else {
          // Push the relative path from the PLUGIN_CACHE_DIR
          results.push(path.relative(PLUGIN_CACHE_DIR, filePath));
        }
      });
      return results;
    }

    const files = listFilesRecursively(PLUGIN_CACHE_DIR);
    res.status(200).json({ files });
  } catch (err) {
    console.error('Error reading plugin cache directory:', err);
    res.status(500).json({ error: 'Unable to read plugin cache directory.' });
  }
});

/**
 * DELETE /file/collection/reset
 * @description
 * Deletes all active landmarks and recording log files.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 *
 * @returns {void} Responds with JSON message indicating success or error
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "All landmarks and logs deleted."
 * }
 *
 * @example
 * // Error response (403 Forbidden):
 * {
 *   "error": "Not in dev mode. Deletion not allowed."
 * }
 *
 * @example
 * // Error response (500 Internal Server Error):
 * {
 *   "error": "Failed to delete landmarks and logs."
 * }
 */
router.delete('/collection/reset', async (req, res) => {
  const configPath = join('/data', 'external-plugin-config.json');

  try {
    const configRaw = readFileSync(configPath, 'utf8');
    const config = JSON.parse(configRaw);

    if (config.DEV_MODE !== 1) {
      return res
        .status(403)
        .json({ error: 'Not in dev mode. Deletion not allowed.' });
    }
  } catch (err) {
    // File not found or parsing error
    return res
      .status(403)
      .json({ error: 'Not in dev mode. Deletion not allowed.' });
  }

  try {
    await deleteAllLandmarks();

    // delete all *.log* files in the /data/recording directory
    readdir(PUBLIC_FOLDER, (err, files) => {
      if (err) {
        console.error(`Error reading directory: ${err.message}`);
        return;
      }
      const logFiles = files.filter(file => file.match(/\.log(\.\d+)?$/));
      if (logFiles.length === 0) {
        console.log('No .log* files to delete.');
        return;
      }

      for (const file of logFiles) {
        const fullPath = path.join(PUBLIC_FOLDER, file);
        unlink(fullPath, unlinkErr => {
          if (unlinkErr) {
            console.error(`Failed to delete ${fullPath}: ${unlinkErr.message}`);
          } else {
            console.log(`Deleted: ${fullPath}`);
          }
        });
      }
    });

    res.status(200).json({ message: 'All landmarks and logs deleted.' });
  } catch (err) {
    console.error('Error deleting records:', err);
    res.status(500).json({ error: 'Failed to delete landmarks and logs.' });
  }
});

/**
 * POST /file/collection/save
 * @description
 * Saves the current sensor data (logs, DB files, landmarks) to a compressed archive.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 *
 * @returns {void} Responds with JSON message indicating the script was launched
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "Save collection script launched in background."
 * }
 *
 * @example
 * // Error response (403 Forbidden):
 * {
 *   "error": "Not in dev mode. Save not allowed."
 * }
 */
router.post('/collection/save', (req, res) => {
  const configPath = join('/data', 'external-plugin-config.json');

  try {
    const configRaw = readFileSync(configPath, 'utf8');
    const config = JSON.parse(configRaw);

    if (config.DEV_MODE !== 1) {
      return res
        .status(403)
        .json({ error: 'Not in dev mode. Save not allowed.' });
    }
  } catch (err) {
    return res
      .status(403)
      .json({ error: 'Not in dev mode. Save not allowed.' });
  }

  spawn(
    'systemd-run',
    [
      '--unit=collection-save',
      '--description=Save collection independently of odc-api',
      '/opt/odc-api/collection-save.sh',
    ],
    {
      detached: true,
      stdio: 'ignore',
    },
  ).unref();

  res
    .status(200)
    .json({ message: 'Save collection script launched in background.' });
});

/**
 * POST /file/collection/load/:cache_name
 * @description
 * Restores a previously saved collection archive.
 *
 * @param {Request} req - The HTTP request object
 * @param {Response} res - The HTTP response object
 * @param {string} req.params.cache_name - The name of the saved collection archive without the .tar.gz extension (e.g. collection_2025041505)
 *
 * @returns {void} Responds with JSON message indicating the restore was started
 *
 * @example
 * // Success response (200 OK):
 * {
 *   "message": "Restore started in background"
 * }
 *
 * @example
 * // Error response (403 Forbidden):
 * {
 *   "error": "Not in dev mode. Save not allowed."
 * }
 *
 * @example
 * // Error response (404 Not Found):
 * {
 *   "error": "Specified collection archive does not exist"
 * }
 */
router.post('/collection/load/:cache_name', (req, res) => {
  const { cache_name } = req.params;
  console.log('Collection load request received for:', cache_name);

  const configPath = join('/data', 'external-plugin-config.json');

  try {
    const configRaw = readFileSync(configPath, 'utf8');
    const config = JSON.parse(configRaw);

    if (config.DEV_MODE !== 1) {
      return res
        .status(403)
        .json({ error: 'Not in dev mode. Save not allowed.' });
    }
  } catch (err) {
    return res
      .status(403)
      .json({ error: 'Not in dev mode. Save not allowed.' });
  }

  const archivePath = join('/data/recording/', `${cache_name}.tar.gz`);
  if (!fs.existsSync(archivePath)) {
    return res
      .status(404)
      .json({ error: 'Specified collection archive does not exist' });
  }

  // Launch restoration script in a separate systemd unit
  const scriptPath = '/opt/odc-api/collection-load.sh';

  spawn('systemd-run', ['--unit=collection-load', scriptPath, archivePath], {
    detached: true,
    stdio: 'ignore',
  }).unref();

  res.status(200).json({ message: 'Restore started in background' });
});

export default router;

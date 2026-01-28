import {
  UPLOAD_PATH,
  ZOO_UPLOADED_PATH,
  ZOO_V2_UPLOADED_PATH,
} from '../config';
import { Router } from 'express';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  promises as fsPromises,
  rmSync,
  mkdirSync,
  unlinkSync,
  writeFileSync,
  readdirSync,
} from 'fs';

import path from 'path';
import { updateUploadedModelHash } from 'sqlite/modelZoo';
import { getHash } from 'util/index';
import {
  allPluginConfigs,
  startPlugin,
  stopPlugin,
} from 'services/pluginService';
import { getPathsForPlugin } from 'services/pluginUpdateService';
import { Instrumentation } from 'util/instrumentation';

const router = Router();

router.post('/', (req, res) => {
  try {
    req.pipe(req.busboy); // Pipe it trough busboy

    req.busboy.on('file', (fieldname, file, data) => {
      const filename = data && data.filename ? data.filename : 'upload.raucb';
      console.log(`Upload of '${filename}' started`);
      // Create a write stream of the new file
      try {
        try {
          if (existsSync(UPLOAD_PATH + filename)) {
            rmSync(UPLOAD_PATH + filename);
          }
        } catch (e: unknown) {
          console.log('Failed deleting outdated file during upload');
        }
        const fstream = createWriteStream(UPLOAD_PATH + filename);
        // Pipe it trough
        file.pipe(fstream);

        // On finish of the upload
        fstream.on('close', () => {
          console.log(`Upload of '${filename}' finished`);
          res.json({
            output: 'done',
          });
        });
      } catch (e: unknown) {
        console.log(e);
        res.json({
          error: e,
        });
      }
    });
  } catch (e: unknown) {
    console.log(e);
    res.json({
      error: e,
    });
  }
});

/**
 * POST /upload/zoo/:model_id
 *
 * Expected multipart/form-data:
 * - Field "filename": (string) e.g. "3d6f0...-weights.blob"
 * - Field "json": (string) metadata content
 * - File "blob": the binary file data
 *
 * Files are stored under /data/zoo-uploaded/<model_id>/.
 * The blob is stored using the provided filename.
 * The metadata file is saved with the same base name but with "-metadata.json".
 */
router.post('/zoo/:model_id', (req, res) => {
  const { model_id } = req.params;
  let filename = '';
  let jsonData = '';
  let blobUploaded = false;
  let finalized = false;

  const modelUploadPath = path.join(ZOO_UPLOADED_PATH, model_id, '/');

  try {
    mkdirSync(modelUploadPath, { recursive: true });

    // delete all the files from directory if available
    const files = readdirSync(modelUploadPath);
    for (const file of files) {
      rmSync(path.join(modelUploadPath, file));
    }
  } catch (err) {
    console.error(`Error creating directory ${modelUploadPath}`, err);
    return res
      .status(500)
      .json({ error: 'Failed to create upload directory.' });
  }

  req.pipe(req.busboy);

  req.busboy.on('field', (fieldname, val) => {
    if (fieldname === 'filename') {
      filename = val;
    } else if (fieldname === 'json') {
      jsonData = val;
    }
  });

  req.busboy.on('file', (fieldname, file, data) => {
    if (fieldname !== 'blob') return;

    if (!filename) {
      return res.status(400).json({ error: 'Missing filename field' });
    }

    const blobPath = `${modelUploadPath}${filename}`;

    if (existsSync(blobPath)) {
      try {
        rmSync(blobPath);
      } catch (err) {
        console.error(`Error removing existing blob file: ${blobPath}`, err);
      }
    }

    const fstream = createWriteStream(blobPath);
    file.pipe(fstream);

    fstream.on('close', async () => {
      console.log(`Blob file '${filename}' uploaded for model '${model_id}'`);
      blobUploaded = true;
      await finalizeUpload();
    });
  });

  req.busboy.on('finish', async () => {
    await finalizeUpload();
  });

  async function finalizeUpload() {
    if (finalized || !blobUploaded) return;
    finalized = true;

    let metadataFilename = '';
    let hash = '';
    if (filename.endsWith('-weights.blob')) {
      hash = filename.replace('-weights.blob', '');
      metadataFilename = `${hash}-metadata.json`;
    } else {
      const dotIndex = filename.lastIndexOf('.');
      const baseName =
        dotIndex !== -1 ? filename.substring(0, dotIndex) : filename;
      metadataFilename = `${baseName}-metadata.json`;
    }

    const metadataPath = `${modelUploadPath}${metadataFilename}`;

    if (existsSync(metadataPath)) {
      try {
        rmSync(metadataPath);
      } catch (err) {
        console.error(
          `Error removing existing metadata file: ${metadataPath}`,
          err,
        );
      }
    }

    try {
      writeFileSync(metadataPath, jsonData, {
        encoding: 'utf-8',
      });
      console.log(
        `Metadata file '${metadataFilename}' saved for model '${model_id}'`,
      );
    } catch (err) {
      console.error('Error writing metadata file', err);
      return res.status(500).json({ error: 'Error writing metadata file' });
    }

    // Make sure the uploaded model is registered in Model Zoo DB
    await updateUploadedModelHash(model_id, hash);

    return res.json({
      output: 'done',
      model_id,
      blob_filename: filename,
      metadata_filename: metadataFilename,
    });
  }
});

/**
 * POST /upload/zoo/2/:model_id/:version
 *
 * Expected multipart/form-data:
 * - Field "json": (string) metadata content
 * - File "blob": the binary file data
 *
 * Files are stored under /data/zoo_v2-uploaded/
 * The blob is stored using the filename: <model_id>_<version>.blob
 * The metadata file is saved with the same base name but with ".json".
 */
router.post('/zoo/2/:model_id/:version', (req, res) => {
  const { model_id, version } = req.params;
  let filename = '';
  let jsonData = '';
  let expectedHash = '';
  let expectedVersion = -1;
  let uploadedHash = '-1'; // Default should be different than any valid hash
  let blobUploaded = false;
  let finalized = false;

  const modelDirPath = path.join(ZOO_V2_UPLOADED_PATH, model_id, '/');

  try {
    mkdirSync(modelDirPath, { recursive: true });

    // delete all the files from directory if available
    const files = readdirSync(modelDirPath);
    for (const file of files) {
      rmSync(path.join(modelDirPath, file));
    }
  } catch (err) {
    console.error(`Error creating directory ${modelDirPath}`, err);
    return res
      .status(500)
      .json({ error: 'Failed to create upload directory.' });
  }

  const versionNumber = parseInt(version, 10);
  if (isNaN(versionNumber) || versionNumber < 0) {
    return res.status(400).json({ error: 'Invalid version number' });
  }

  filename = `${model_id}_${versionNumber}`;
  const blob_name = `${filename}.blob`;
  const json_name = `${filename}.json`;

  const blobPath = path.join(modelDirPath, blob_name);
  const metadataPath = path.join(modelDirPath, json_name);

  req.pipe(req.busboy);

  req.busboy.on('field', (fieldname, val) => {
    if (fieldname === 'json') {
      jsonData = val;
    }
  });

  req.busboy.on('file', (fieldname, file, data) => {
    if (fieldname !== 'blob') return;

    if (existsSync(blobPath)) {
      try {
        rmSync(blobPath);
      } catch (err) {
        console.error(`Error removing existing blob file: ${blobPath}`, err);
      }
    }

    const fstream = createWriteStream(blobPath);
    file.pipe(fstream);

    fstream.on('close', async () => {
      console.log(`Blob file '${filename}' uploaded for model '${model_id}'`);
      blobUploaded = true;
      await finalizeUpload();
    });
  });

  req.busboy.on('finish', async () => {
    await finalizeUpload();
  });

  async function finalizeUpload() {
    if (finalized || !blobUploaded) return;
    finalized = true;

    if (existsSync(metadataPath)) {
      try {
        rmSync(metadataPath);
      } catch (err) {
        console.error(
          `Error removing existing metadata file: ${metadataPath}`,
          err,
        );
      }
    }

    try {
      writeFileSync(metadataPath, jsonData, {
        encoding: 'utf-8',
      });
      console.log(
        `Metadata file '${metadataPath}' saved for model '${model_id}'`,
      );
    } catch (err) {
      console.error('Error writing metadata file', err);
      return res.status(500).json({ error: 'Error writing metadata file' });
    }

    let metadata: any = {};
    try {
      metadata = JSON.parse(jsonData);
    } catch (err) {
      console.error('Error parsing metadata JSON', err);
      return res.status(400).json({ error: 'Invalid metadata JSON' });
    }
    if (!metadata.model_hash || !metadata.version) {
      return res
        .status(400)
        .json({ error: 'Metadata must include model_hash and version fields' });
    }
    expectedHash = metadata.model_hash;
    expectedVersion = parseInt(metadata.version, 10);

    uploadedHash = await getHash(blobPath, 'md5');

    if (uploadedHash !== expectedHash) {
      return res.json({
        error: 'Hash mismatch',
        expected: expectedHash,
        uploaded: uploadedHash,
      });
    }
    if (expectedVersion !== versionNumber) {
      return res.json({
        error: 'Version mismatch',
        expected: expectedVersion,
        uploaded: versionNumber,
      });
    }

    await updateUploadedModelHash(model_id, uploadedHash, versionNumber);

    return res.json({
      output: 'done',
      model_id,
      uploaded_version: versionNumber,
      uploaded_hash: uploadedHash,
    });
  }
});

/**
 * POST /upload/plugin/:pluginName
 *
 * Expected multipart/form-data:
 * - Field "hash": (string) expected SHA256 hash of the plugin binary
 * - Field "filename": (string) optional original filename
 * - File "blob": the plugin binary file
 *
 * Installs the plugin to /data/plugins/<pluginName>/<pluginName>
 * and restarts the corresponding systemd service.
 */
router.post('/plugin/:pluginName', (req, res) => {
  const { pluginName } = req.params;

  let expectedHash = '';
  let blobUploaded = false;
  let tempPath = '';
  let finalized = false;

  req.pipe(req.busboy);

  req.busboy.on('field', (fieldname, val) => {
    if (fieldname === 'hash') expectedHash = val;
  });

  req.busboy.on('file', (fieldname, file) => {
    if (fieldname !== 'blob') return;

    tempPath = `/tmp/plugin-upload-${Date.now()}`;
    const fstream = createWriteStream(tempPath);
    file.pipe(fstream);

    fstream.on('close', async () => {
      console.log(`Plugin blob uploaded to temp path: ${tempPath}`);
      blobUploaded = true;
      await finalizeUpload();
    });
  });

  req.busboy.on('finish', async () => {
    await finalizeUpload();
  });

  async function finalizeUpload() {
    if (finalized || !blobUploaded) return;
    finalized = true;

    if (!expectedHash) {
      return res.status(400).json({
        error: 'missing_field',
        message: "Required field 'hash' is missing",
      });
    }

    const actualHash = await getHash(tempPath);
    if (actualHash !== expectedHash) {
      unlinkSync(tempPath);
      return res.status(400).json({
        error: 'hash_mismatch',
        message: `Expected hash ${expectedHash}, got ${actualHash}`,
      });
    }

    try {
      const pluginConfig = allPluginConfigs.find(c => c.name === pluginName);
      if (!pluginConfig) {
        return res.status(400).json({
          error: 'unknown_plugin',
          message: `No plugin config found for '${pluginName}'`,
        });
      }

      const paths = getPathsForPlugin(pluginConfig);
      const pluginDir = paths.pluginExecutableDirectory;
      const executablePath = paths.pluginExecutablePath;
      const serviceName = paths.pluginServiceName;

      await fsPromises.mkdir(pluginDir, { recursive: true });

      const previousChecksum = existsSync(executablePath)
        ? await getHash(executablePath)
        : '';

      await stopPlugin(serviceName);

      if (existsSync(executablePath)) {
        await fsPromises.unlink(executablePath);
      }

      await fsPromises.copyFile(tempPath, executablePath);
      chmodSync(executablePath, 0o755);
      await fsPromises.unlink(tempPath);

      await Instrumentation.add({
        event: 'DashcamPluginUpdateSuccess',
        message: JSON.stringify({
          pluginName,
          previousChecksum,
          newChecksum: actualHash,
        }),
      });

      await startPlugin(serviceName);

      res.json({
        output: 'success',
        plugin_name: pluginName,
        installed_path: `${pluginDir}/`,
      });
    } catch (error) {
      res.status(500).json({
        error: 'install_failed',
        message: `Failed to install plugin: ${error}`,
      });
    }
  }
});

export default router;

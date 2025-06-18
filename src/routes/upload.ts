import { UPLOAD_PATH, ZOO_UPLOADED_PATH } from '../config';
import { Router } from 'express';
import {
  createWriteStream,
  existsSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readdirSync,
} from 'fs';
import path from 'path';
import { updateUploadedModelHash } from 'sqlite/modelZoo';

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

export default router;

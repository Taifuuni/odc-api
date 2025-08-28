/**
 * UPLOAD STRATEGIES:
 * 1. Signed URLs (preferred): Request signed URLs from HM API, upload directly to S3
 * 2. Direct Upload (fallback): Upload files through HM API when signed URLs unavailable
 *
 * FALLBACK LOGIC:
 * - Always attempt signed URL upload first
 * - Fall back to direct upload if signed URLs fail or are unavailable (404)
 *
 * FILE HANDLING:
 * - Log files: Send .log, .log.1 and .log.2 for mode='all' or just .log for mode='newest'
 * - Database files: Ignore mode and send .db, .db-wal, .db-shm with shared timestamps
 */

import { promises as fs, existsSync } from 'fs';
import { join } from 'path';
import { callHmApi } from './api';
import { getUtcTimestampString } from './index';
import { PUBLIC_FOLDER } from '../config';
import { getDbPath } from '../sqlite';
import { getAgent } from './lte';
import fetch from 'node-fetch';

const RETRY_DELAY = 1000;
const MAX_RETRIES = 3;

// Public Interface

export interface UploadRequest {
  logs?: string[];
  databases?: string[];
  mode: 'newest' | 'all'; // Only affects logs; databases always upload all related files
}

export interface UploadResult {
  success: boolean;
  uploaded: string[];
  failed: string[];
  errors: string[];
}

// Internal Types

interface UploadContext {
  filePath: string;
  fileName: string;
  finalFileName: string;
  folder: string;
  timestamp: string;
  fileSize: number;
  isDatabase: boolean;
}

// S3 Upload Types
interface S3UploadRequest {
  fileName: string;
  size: number;
  type: 'database' | 'log';
  checksum?: string;
}

interface S3UploadResponse {
  fileName: string;
  uploadId: string;
  key: string;
  signedUrls: string[];
  partSize: number;
  expiresAt: string;
}

interface S3Part {
  ETag: string;
  PartNumber: number;
  size: number;
}

interface SingleFileUploadResult {
  success: boolean;
  error?: string;
}

function getLogFiles(logName: string, mode: 'newest' | 'all'): string[] {
  const baseFile = logName.endsWith('.log') ? logName : `${logName}.log`;
  const files = [baseFile];

  if (mode === 'all') {
    files.push(`${baseFile}.1`, `${baseFile}.2`);
  }

  return files;
}

function getDbFiles(dbName: string): string[] {
  const baseFile = dbName.endsWith('.db') ? dbName : `${dbName}.db`;
  return [baseFile, `${baseFile}-wal`, `${baseFile}-shm`];
}

function createUploadContext(
  filePath: string,
  fileName: string,
  folder: string,
  sharedTimestamp?: string,
): UploadContext {
  const timestamp = sharedTimestamp || getUtcTimestampString();
  const isDatabase = fileName.includes('.db');

  // Generate final filename with timestamp
  let finalFileName = fileName;
  const suffixes = ['.db-wal', '.db-shm', '.db', '.log.1', '.log.2', '.log'];
  for (const suffix of suffixes) {
    if (fileName.endsWith(suffix)) {
      finalFileName = `${fileName.slice(0, -suffix.length)}-${timestamp}${suffix}`;
      break;
    }
  }

  return {
    filePath,
    fileName,
    finalFileName,
    folder,
    timestamp,
    fileSize: 0, // Will be set by caller
    isDatabase,
  };
}

async function uploadPartToS3(url: string, part: Buffer): Promise<string> {
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
    },
    body: part,
    agent: getAgent(),
  });

  if (!response.ok) {
    throw new Error(
      `S3 part upload failed: ${response.status} - ${response.statusText}`,
    );
  }

  const ETag: string | undefined = response.headers
    .get('etag')
    ?.replace(/^"(.+(?="$))"$/, '$1');

  if (!ETag) {
    throw new Error('ETag is missing from S3 response');
  }

  return ETag;
}

async function uploadPartWithOptimizedRetry(
  url: string,
  partData: Buffer,
  partNumber: number,
): Promise<string> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await uploadPartToS3(url, partData);
    } catch (error) {
      if (attempt === MAX_RETRIES - 1) throw error;
      console.log(`Part ${partNumber} retry ${attempt + 1}/${MAX_RETRIES}`);
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
    }
  }

  throw new Error(`Max retries (${MAX_RETRIES}) exceeded`);
}

async function readFilePart(
  fileHandle: fs.FileHandle,
  start: number,
  size: number,
  reusableBuffer: Uint8Array,
): Promise<Buffer> {
  const { bytesRead } = await fileHandle.read(reusableBuffer, 0, size, start);
  // Create a new buffer with only the bytes read to avoid holding large buffer references
  return Buffer.from(reusableBuffer.subarray(0, bytesRead));
}

// Core Upload Functions

async function requestSignedUrlsFromHM(
  context: UploadContext,
): Promise<S3UploadResponse | null> {
  try {
    const uploadRequest: S3UploadRequest = {
      fileName: context.finalFileName,
      size: context.fileSize,
      type: context.isDatabase ? 'database' : 'log',
    };

    const response = await callHmApi(
      '/companion/debug/request-upload',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: [uploadRequest],
          folder: context.folder,
        }),
      },
      true,
      3,
      1000,
    );

    if (!response.ok) {
      if (response.status === 404) {
        console.log('Signed URLs not available, will use direct upload');
        return null;
      }
      throw new Error(`Failed to get signed URLs: ${response.status}`);
    }

    const responseData = (await response.json()) as {
      uploads: S3UploadResponse[];
    };
    return responseData.uploads[0];
  } catch (error) {
    console.log('Error requesting signed URLs:', error);
    return null;
  }
}

async function uploadViaSignedUrls(
  context: UploadContext,
  signedUrlData: S3UploadResponse,
): Promise<SingleFileUploadResult> {
  try {
    console.log(
      `Uploading ${context.fileName} via signed URLs (${signedUrlData.signedUrls.length} parts)`,
    );

    // Upload file parts to S3
    const parts = await uploadFileToS3Parts(
      signedUrlData.signedUrls,
      context.filePath,
      signedUrlData.partSize,
    );

    // Complete the multipart upload
    const completeResponse = await callHmApi(
      '/companion/debug/complete-upload',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId: signedUrlData.uploadId,
          key: signedUrlData.key,
          parts: parts.map(p => ({ ETag: p.ETag, PartNumber: p.PartNumber })),
        }),
      },
      true,
      3,
      1000,
    );

    if (!completeResponse.ok) {
      throw new Error(
        `Failed to complete S3 upload: ${completeResponse.status}`,
      );
    }

    console.log(
      `Successfully uploaded ${context.fileName} via signed URLs as ${context.finalFileName}`,
    );
    return { success: true };
  } catch (error: unknown) {
    console.error(`Signed URL upload failed for ${context.fileName}:`, error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : 'Signed URL upload failed',
    };
  }
}

// Legacy endpoint where HM server handles upload to S3. Does not support multipart uploads.
async function uploadFileToHM(
  context: UploadContext,
): Promise<SingleFileUploadResult> {
  try {
    console.log(`Uploading ${context.fileName} via direct upload`);

    const fileContent = await fs.readFile(context.filePath);
    let requestBody: Record<string, unknown>;

    if (context.isDatabase) {
      requestBody = {
        file: fileContent.toString('base64'),
        folder: context.folder,
        name: context.finalFileName,
        encoding: 'base64',
        type: 'database',
      };
    } else {
      requestBody = {
        log: fileContent.toString('utf-8'),
        folder: context.folder,
        name: context.finalFileName,
        type: 'log',
      };
    }

    const response = await callHmApi(
      '/companion/debug/',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      },
      true,
      5,
      1000,
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `HTTP ${response.status}: ${response.statusText} - ${errorText}`,
      );
    }

    console.log(
      `Successfully uploaded ${context.fileName} via direct upload as ${context.finalFileName}`,
    );
    return { success: true };
  } catch (error: unknown) {
    console.error(`Direct upload failed for ${context.fileName}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Direct upload failed',
    };
  }
}

async function uploadFileToS3Parts(
  signedUrls: string[],
  filePath: string,
  partSize: number,
): Promise<S3Part[]> {
  const fileHandle = await fs.open(filePath, 'r');
  const parts: S3Part[] = [];
  const fileSize = (await fs.stat(filePath)).size;

  // Pre-allocate reusable buffer for file reads (avoiding repeated allocations)
  const reusableBuffer = new Uint8Array(partSize);

  let nextPartPromise: Promise<Buffer> | null = null;

  if (signedUrls.length > 0) {
    const firstPartSize = Math.min(partSize, fileSize);
    nextPartPromise = readFilePart(
      fileHandle,
      0,
      firstPartSize,
      reusableBuffer,
    );
  }

  try {
    for (let i = 0; i < signedUrls.length; i++) {
      // Wait for current part to be read
      const partData = await nextPartPromise!;

      // Start reading next part AND uploading current part concurrently
      let nextReadPromise: Promise<Buffer> | null = null;
      if (i + 1 < signedUrls.length) {
        const nextStart = (i + 1) * partSize;
        const nextSize = Math.min(partSize, fileSize - nextStart);
        nextReadPromise = readFilePart(
          fileHandle,
          nextStart,
          nextSize,
          reusableBuffer,
        );
      }

      // Periodic progress logging (reduce noise)
      const shouldLog =
        i === 0 || i === signedUrls.length - 1 || (i + 1) % 10 === 0;
      if (shouldLog) {
        console.log(
          `Upload progress: ${i + 1}/${signedUrls.length} parts (${partData.length} bytes)`,
        );
      }

      // Start upload (this runs concurrently with the next read operation)
      const uploadPromise = uploadPartWithOptimizedRetry(
        signedUrls[i],
        partData,
        i + 1,
      );

      // Wait for both upload to complete (for sequential upload requirement)
      // and next read to be ready (for pipelining)
      const [ETag] = await Promise.all([
        uploadPromise,
        nextReadPromise || Promise.resolve(Buffer.alloc(0)),
      ]);

      // Set up next iteration
      nextPartPromise = nextReadPromise;

      parts.push({
        ETag,
        PartNumber: i + 1,
        size: partData.length,
      });
    }
  } finally {
    await fileHandle.close();
  }

  return parts;
}

export async function uploadFileToS3(
  filePath: string,
  fileName: string,
  folder = 'bee',
  sharedTimestamp?: string,
): Promise<SingleFileUploadResult> {
  try {
    if (!existsSync(filePath)) {
      return { success: false, error: `File not found: ${filePath}` };
    }

    const stats = await fs.stat(filePath);
    const context = createUploadContext(
      filePath,
      fileName,
      folder,
      sharedTimestamp,
    );
    context.fileSize = stats.size;

    const fileSizeMB = stats.size / 1024 / 1024;
    console.log(
      `Starting upload of ${fileName} (${fileSizeMB.toFixed(2)} MB) from ${filePath}`,
    );

    // Try signed URL approach first (preferred)
    const signedUrlData = await requestSignedUrlsFromHM(context);
    if (signedUrlData) {
      const result = await uploadViaSignedUrls(context, signedUrlData);
      if (result.success) {
        return result;
      }
      console.log('Signed URL upload failed, falling back to direct upload');
    }

    // Fallback to direct upload
    return await uploadFileToHM(context);
  } catch (error: unknown) {
    console.error(`Error during upload of ${fileName}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown upload error',
    };
  }
}

function findLogFiles(
  request: UploadRequest,
): Array<{ path: string; name: string }> {
  const filesToUpload: Array<{ path: string; name: string }> = [];
  const missingFiles: string[] = [];

  if (!request.logs || request.logs.length === 0) {
    return filesToUpload;
  }

  for (const logName of request.logs) {
    const logFiles = getLogFiles(logName, request.mode);

    for (const logFile of logFiles) {
      const filePath = join(PUBLIC_FOLDER, logFile);

      if (existsSync(filePath)) {
        filesToUpload.push({ path: filePath, name: logFile });
      } else if (logFile === logFiles[0]) {
        // Only report error for the main file, not the .1, .2 versions
        missingFiles.push(`Log file not found: ${logFile}`);
      }
    }
  }

  if (missingFiles.length > 0) {
    console.warn('Missing log files:', missingFiles);
  }

  return filesToUpload;
}

function findDatabaseFiles(
  request: UploadRequest,
): Map<
  string,
  { timestamp: string; files: Array<{ path: string; name: string }> }
> {
  const databaseGroups = new Map<
    string,
    { timestamp: string; files: Array<{ path: string; name: string }> }
  >();
  const missingFiles: string[] = [];

  if (!request.databases || request.databases.length === 0) {
    return databaseGroups;
  }

  for (const dbName of request.databases) {
    const dbFiles = getDbFiles(dbName);
    const timestamp = getUtcTimestampString(); // Single timestamp for all related db files
    const dbGroup = {
      timestamp,
      files: [] as Array<{ path: string; name: string }>,
    };

    for (const dbFile of dbFiles) {
      let filePath = join(PUBLIC_FOLDER, dbFile);

      // Try configured DB path if not found in public folder
      if (!existsSync(filePath)) {
        try {
          const configuredDbPath = getDbPath('db_path');
          const dbDirectory = configuredDbPath.substring(
            0,
            configuredDbPath.lastIndexOf('/'),
          );
          filePath = join(dbDirectory, dbFile);
        } catch (e) {
          console.error(`Error getting db path for ${dbFile}:`, e);
        }
      }

      if (existsSync(filePath)) {
        dbGroup.files.push({ path: filePath, name: dbFile });
      } else if (dbFile === dbFiles[0]) {
        // Only report error for the main .db file, not the -wal, -shm versions
        missingFiles.push(`Database file not found: ${dbFile}`);
      }
    }

    if (dbGroup.files.length > 0) {
      databaseGroups.set(dbName, dbGroup);
    }
  }

  if (missingFiles.length > 0) {
    console.warn('Missing database files:', missingFiles);
  }

  return databaseGroups;
}

export async function uploadFilesOnDemand(
  request: UploadRequest,
): Promise<UploadResult> {
  const result: UploadResult = {
    success: true,
    uploaded: [],
    failed: [],
    errors: [],
  };

  try {
    // Discover files to upload
    const logFiles = findLogFiles(request);
    const databaseGroups = findDatabaseFiles(request);

    const totalFiles =
      logFiles.length +
      Array.from(databaseGroups.values()).reduce(
        (sum, group) => sum + group.files.length,
        0,
      );

    console.log(
      `Starting upload of ${totalFiles} files (${logFiles.length} logs, ${databaseGroups.size} database groups)`,
    );

    // Upload log files
    for (const { path, name } of logFiles) {
      try {
        const uploadResult = await uploadFileToS3(path, name);

        if (uploadResult.success) {
          result.uploaded.push(name);
          console.log(`✓ Uploaded log file: ${name}`);
        } else {
          result.failed.push(name);
          result.errors.push(`${name}: ${uploadResult.error}`);
          result.success = false;
          console.error(
            `Failed to upload log file ${name}: ${uploadResult.error}`,
          );
        }
      } catch (error) {
        const errorMsg =
          error instanceof Error ? error.message : 'Unknown error';
        result.failed.push(name);
        result.errors.push(`${name}: ${errorMsg}`);
        result.success = false;
        console.error(`Exception uploading log file ${name}:`, error);
      }
    }

    // Upload database file groups (with shared timestamps)
    for (const [dbName, dbGroup] of databaseGroups) {
      console.log(
        `Uploading database group "${dbName}" (${dbGroup.files.length} files) with timestamp: ${dbGroup.timestamp}`,
      );

      for (const { path, name } of dbGroup.files) {
        try {
          const uploadResult = await uploadFileToS3(
            path,
            name,
            'bee',
            dbGroup.timestamp,
          );

          if (uploadResult.success) {
            result.uploaded.push(name);
            console.log(`✓ Uploaded database file: ${name}`);
          } else {
            result.failed.push(name);
            result.errors.push(`${name}: ${uploadResult.error}`);
            result.success = false;
            console.error(
              `Failed to upload database file ${name}: ${uploadResult.error}`,
            );
          }
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : 'Unknown error';
          result.failed.push(name);
          result.errors.push(`${name}: ${errorMsg}`);
          result.success = false;
          console.error(`Exception uploading database file ${name}:`, error);
        }
      }
    }

    console.log(
      `Upload batch complete. Success: ${result.uploaded.length}, Failed: ${result.failed.length}`,
    );

    return result;
  } catch (error) {
    console.error('Fatal error in upload batch:', error);
    const errorMsg =
      error instanceof Error ? error.message : 'Unknown fatal error';
    result.success = false;
    result.errors.push(`Fatal error: ${errorMsg}`);
    return result;
  }
}

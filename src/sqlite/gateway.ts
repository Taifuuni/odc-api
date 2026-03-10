import { GatewayRequests } from '../../src/entities/entities/GatewayRequests';
import { GatewayResponses } from '../../src/entities/entities/GatewayResponses';
import { getAppDataSource } from 'sqlite';
import { LessThan } from 'typeorm';

// gatewayStore.ts
// SQLite-backed replacement for in-memory requestQueue and responseMap

export interface GatewayHttpRequestRow {
  jobId: number;
  method: string;
  url: string;
  headers: string; // JSON
  options: string; // JSON
  body: string | null; // base64 encoded
  timestamp: number;
}

export interface GatewayHttpResponseRow {
  jobId: number;
  status: number;
  statusText: string;
  headers: string; // JSON
  body: string; // base64 encoded
  url: string;
  timestamp: number;
}

// ---------- Requests ----------

export async function addRequest(req: GatewayHttpRequestRow) {
  const repo = getAppDataSource().getRepository(GatewayRequests);

  await repo.save({
    jobId: req.jobId,
    method: req.method,
    url: req.url,
    headers: req.headers,
    options: req.options,
    body: req.body,
    timestamp: req.timestamp,
  });
}

export async function deleteRequest(jobId: number) {
  const repo = getAppDataSource().getRepository(GatewayRequests);
  await repo.delete({ jobId });
}

export async function cleanupOldRequests(maxAgeSeconds: number, now: number) {
  const repo = getAppDataSource().getRepository(GatewayRequests);
  await repo.delete({
    timestamp: LessThan(now - maxAgeSeconds),
  });
}

export async function listPendingRequests(
  maxAgeSeconds: number,
  now: number,
): Promise<GatewayHttpRequestRow[]> {
  const repo = getAppDataSource().getRepository(GatewayRequests);

  // Return remaining, ordered
  return repo.find({
    order: {
      timestamp: 'ASC',
    },
  });
}

export async function requestExists(jobId: number): Promise<boolean> {
  const repo = getAppDataSource().getRepository(GatewayRequests);

  return repo.exist({
    where: { jobId },
  });
}

export async function getPendingRequestCount(): Promise<number> {
  const repo = getAppDataSource().getRepository(GatewayRequests);

  return repo.count();
}

// ---------- Responses ----------

export async function addResponse(resp: GatewayHttpResponseRow) {
  const repo = getAppDataSource().getRepository(GatewayResponses);

  await repo.save({
    jobId: resp.jobId,
    status: resp.status,
    statusText: resp.statusText,
    headers: resp.headers,
    body: resp.body,
    url: resp.url,
    timestamp: resp.timestamp,
  });
}

export async function getResponse(
  jobId: number,
): Promise<GatewayHttpResponseRow | null> {
  const repo = getAppDataSource().getRepository(GatewayResponses);

  return repo.findOne({
    where: { jobId },
  });
}

export async function deleteResponse(jobId: number) {
  const repo = getAppDataSource().getRepository(GatewayResponses);
  await repo.delete({ jobId });
}

export async function cleanupOldResponses(maxAgeSeconds: number, now: number) {
  const repo = getAppDataSource().getRepository(GatewayResponses);

  await repo.delete({
    timestamp: LessThan(now - maxAgeSeconds),
  });
}

export async function clearAppProxyTables() {
  const responseRepo = getAppDataSource().getRepository(GatewayResponses);
  const requestRepo = getAppDataSource().getRepository(GatewayRequests);

  await responseRepo.clear();
  await requestRepo.clear();
}

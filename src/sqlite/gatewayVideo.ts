import { DataSource, MoreThan } from 'typeorm';
import { GatewayVideo } from '../entities/entities/GatewayVideo';
import { getAppDataSource } from 'sqlite';

export enum GatewayVideoStatus {
  PENDING = 'pending',
  UPLOADING = 'uploading',
  UPLOADED = 'uploaded',
  FAILED = 'failed',
}

const VALID_STATUSES: GatewayVideoStatus[] = [
  GatewayVideoStatus.PENDING,
  GatewayVideoStatus.UPLOADING,
  GatewayVideoStatus.UPLOADED,
  GatewayVideoStatus.FAILED,
];

export type GatewayVideoHeaders = Record<string, string>;

export const isValidStatus = (status: string): status is GatewayVideoStatus => {
  return VALID_STATUSES.includes(status as GatewayVideoStatus);
};

export const addGatewayVideo = async (
  name: string,
  uploadUrl: string,
  filePath: string,
  fileHash: string,
  headers: GatewayVideoHeaders = {},
): Promise<GatewayVideo> => {
  const repo = getAppDataSource().getRepository(GatewayVideo);

  const existing = await repo.findOneBy({ name, uploadUrl, filePath });
  if (existing) {
    return existing;
  }

  const entry = repo.create({
    name,
    uploadUrl,
    headers: JSON.stringify(headers),
    filePath,
    fileHash,
    status: GatewayVideoStatus.PENDING,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  return repo.save(entry);
};

export const getPendingGatewayVideos = async (
  sinceId?: number,
): Promise<GatewayVideo[]> => {
  const repo = getAppDataSource().getRepository(GatewayVideo);
  const where: Record<string, unknown> = { status: GatewayVideoStatus.PENDING };
  if (sinceId !== undefined) {
    where.id = MoreThan(sinceId);
  }
  return repo.find({ where, order: { id: 'ASC' } });
};

export const getAllGatewayVideos = async (
  sinceId?: number,
  status?: string,
): Promise<GatewayVideo[]> => {
  const repo = getAppDataSource().getRepository(GatewayVideo);
  const where: Record<string, unknown> = {};
  if (sinceId !== undefined) {
    where.id = MoreThan(sinceId);
  }
  if (status && isValidStatus(status)) {
    where.status = status;
  }
  return repo.find({ where, order: { id: 'ASC' } });
};

export const updateGatewayVideoStatus = async (
  id: number,
  status: GatewayVideoStatus,
): Promise<GatewayVideo | null> => {
  const repo = getAppDataSource().getRepository(GatewayVideo);
  const entry = await repo.findOneBy({ id });
  if (!entry) {
    return null;
  }
  entry.status = status;
  entry.updatedAt = Date.now();
  return repo.save(entry);
};

export const deleteGatewayVideo = async (
  id: number,
): Promise<{ deleted: boolean }> => {
  const repo = getAppDataSource().getRepository(GatewayVideo);
  const entry = await repo.findOneBy({ id });
  if (!entry) {
    return { deleted: false };
  }

  await repo.delete({ id });
  return { deleted: true };
};

export const deleteOldGatewayVideos = async (dataSource: DataSource) => {
  try {
    const repo = dataSource.getRepository(GatewayVideo);
    await repo.delete({
      status: GatewayVideoStatus.UPLOADED,
    });
    await repo.delete({
      status: GatewayVideoStatus.FAILED,
    });
  } catch (error) {
    console.error('Error deleting old gateway videos:', error);
  }
};

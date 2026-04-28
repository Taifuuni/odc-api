import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('gateway_videos')
export class GatewayVideo {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number;

  @Column('text', { name: 'name' })
  name: string;

  @Column('text', { name: 'upload_url' })
  uploadUrl: string;

  @Column('text', { name: 'headers', default: () => "'{}'" })
  headers: string;

  @Column('text', { name: 'file_path' })
  filePath: string;

  @Column('text', { name: 'file_hash' })
  fileHash: string;

  @Column('text', { name: 'status', default: () => "'pending'" })
  status: string;

  @Column('real', { name: 'created_at' })
  createdAt: number;

  @Column('real', { name: 'updated_at' })
  updatedAt: number;
}

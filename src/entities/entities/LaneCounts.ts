import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('lane_counts')
export class LaneCounts {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number | null;

  @Column('integer', { name: 'ts' })
  ts: number;

  @Column('text', { name: 'image_name' })
  imageName: string;

  @Column('real', { name: 'cam_lat', nullable: true, default: () => '0' })
  camLat: number | null;

  @Column('real', { name: 'cam_lon', nullable: true, default: () => '0' })
  camLon: number | null;

  @Column('integer', { name: 'count' })
  count: number;

  @Column('real', { name: 'cam_heading', nullable: true, default: () => '0' })
  camHeading: number | null;

  @Column('real', { name: 'cam_yaw', nullable: true, default: () => '0' })
  camYaw: number | null;

  @Column('real', { name: 'confidence', nullable: true, default: () => '0' })
  confidence: number | null;
}

import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('map_features')
export class MapFeatures {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number | null;

  @Column('real', { name: 'lat', nullable: true })
  lat: number | null;

  @Column('real', { name: 'lon', nullable: true })
  lon: number | null;

  @Column('real', { name: 'alt', nullable: true })
  alt: number | null;

  @Column('real', { name: 'azimuth', nullable: true })
  azimuth: number | null;

  @Column('integer', { name: 'class_id', nullable: true })
  classId: number | null;

  @Column('text', { name: 'class_label', nullable: true })
  classLabel: string | null;

  @Column('real', { name: 'width', nullable: true })
  width: number | null;

  @Column('real', { name: 'height', nullable: true })
  height: number | null;

  @Column('integer', { name: 'observation_count', nullable: true })
  observationCount: number | null;

  @Column('real', { name: 'cam_lat', nullable: true })
  camLat: number | null;

  @Column('real', { name: 'cam_lon', nullable: true })
  camLon: number | null;

  @Column('real', { name: 'cam_heading', nullable: true })
  camHeading: number | null;

  @Column('real', { name: 'cam_yaw', nullable: true })
  camYaw: number | null;

  @Column('real', { name: 'cam_yaw_input', nullable: true })
  camYawInput: number | null;

  @Column('real', { name: 'focal_length_px', nullable: true })
  focalLengthPx: number | null;

  @Column('real', { name: 'distance', nullable: true })
  distance: number | null;

  @Column('integer', { name: 'x1', nullable: true })
  x1: number | null;

  @Column('integer', { name: 'x2', nullable: true })
  x2: number | null;

  @Column('real', {
    name: 'pos_confidence',
    nullable: true,
    default: () => '0',
  })
  posConfidence: number | null;

  @Column('real', {
    name: 'depth_confidence',
    nullable: true,
    default: () => '0',
  })
  depthConfidence: number | null;

  @Column('text', { name: 'attributes', nullable: true })
  attributes: string | null;

  @Column('real', {
    name: 'overall_confidence',
    nullable: true,
    default: () => '0',
  })
  overallConfidence: number | null;
}

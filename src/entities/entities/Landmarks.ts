import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('landmarks')
export class Landmarks {
  @PrimaryGeneratedColumn({ type: 'integer', name: 'id' })
  id: number | null;

  @Column('integer', { name: 'ts' })
  ts: number;

  @Column('integer', { name: 'map_feature_id', nullable: true })
  mapFeatureId: number | null;

  @Column('integer', { name: 'framekm_id', nullable: true })
  framekmId: number | null;

  @Column('text', { name: 'image_name' })
  imageName: string;

  @Column('integer', { name: 'image_id', nullable: true })
  imageId: number | null;

  @Column('integer', { name: 'class_id', nullable: true })
  classId: number | null;

  @Column('text', { name: 'class_label', nullable: true })
  classLabel: string | null;

  @Column('integer', { name: 'speed_label', nullable: true })
  speedLabel: number | null;

  @Column('real', { name: 'speed_label_conf', nullable: true })
  speedLabelConf: number | null;

  @Column('real', { name: 'distance', nullable: true })
  distance: number | null;

  @Column('integer', { name: 'x_center', nullable: true })
  xCenter: number | null;

  @Column('integer', { name: 'y_center', nullable: true })
  yCenter: number | null;

  @Column('real', { name: 'lat', nullable: true })
  lat: number | null;

  @Column('real', { name: 'lon', nullable: true })
  lon: number | null;

  @Column('real', { name: 'alt', nullable: true })
  alt: number | null;

  @Column('real', { name: 'azimuth', nullable: true })
  azimuth: number | null;

  @Column('real', { name: 'width', nullable: true })
  width: number | null;

  @Column('real', { name: 'height', nullable: true })
  height: number | null;

  @Column('real', { name: 'pitch', nullable: true })
  pitch: number | null;

  @Column('real', { name: 'roll', nullable: true })
  roll: number | null;

  @Column('real', { name: 'yaw', nullable: true })
  yaw: number | null;

  @Column('real', { name: 'confidence', nullable: true })
  confidence: number | null;

  @Column('integer', { name: 'x1', nullable: true })
  x1: number | null;

  @Column('integer', { name: 'y1', nullable: true })
  y1: number | null;

  @Column('integer', { name: 'x2', nullable: true })
  x2: number | null;

  @Column('integer', { name: 'y2', nullable: true })
  y2: number | null;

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

  @Column('integer', { name: 'track_id', nullable: true })
  trackId: number | null;

  @Column('real', { name: 'tl_azimuth', nullable: true, default: () => '0' })
  tlAzimuth: number | null;

  @Column('text', { name: 'attributes', nullable: true })
  attributes: string | null;

  @Column('real', {
    name: 'pos_confidence',
    nullable: true,
    default: () => '0',
  })
  posConfidence: number | null;

  @Column('integer', {
    name: 'negative_class',
    nullable: true,
    default: () => '0',
  })
  negativeClass: number | null;

  @Column('real', {
    name: 'depth_confidence',
    nullable: true,
    default: () => '0',
  })
  depthConfidence: number | null;

  @Column('real', { name: 'depth_azimuth', nullable: true, default: () => '0' })
  depthAzimuth: number | null;

  @Column('real', {
    name: 'yaw_confidence',
    nullable: true,
    default: () => '0',
  })
  yawConfidence: number | null;

  @Column('real', {
    name: 'track_match_score',
    nullable: true,
    default: () => '-1',
  })
  trackMatchScore: number | null;

  @Column('real', {
    name: 'depth_std_m',
    nullable: true,
    default: () => 'NULL',
  })
  depthStdM: number | null;

  @Column('text', { name: 'model_id', nullable: true })
  modelId: string | null;

  @Column('text', { name: 'model_hash', nullable: true })
  modelHash: string | null;
}

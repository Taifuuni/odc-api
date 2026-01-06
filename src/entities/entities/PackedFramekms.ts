import { Column, Entity } from 'typeorm';

@Entity('packed_framekms')
export class PackedFramekms {
  @Column('integer', { name: 'fkm_id', nullable: true })
  fkmId: number | null;

  @Column('text', { primary: true, name: 'image_name' })
  imageName: string;

  @Column('text', { name: 'image_path', nullable: true })
  imagePath: string | null;

  @Column('real', { name: 'acc_x', nullable: true })
  accX: number | null;

  @Column('real', { name: 'acc_y', nullable: true })
  accY: number | null;

  @Column('real', { name: 'acc_z', nullable: true })
  accZ: number | null;

  @Column('real', { name: 'gyro_x', nullable: true })
  gyroX: number | null;

  @Column('real', { name: 'gyro_y', nullable: true })
  gyroY: number | null;

  @Column('real', { name: 'gyro_z', nullable: true })
  gyroZ: number | null;

  @Column('real', { name: 'xdop', nullable: true })
  xdop: number | null;

  @Column('real', { name: 'ydop', nullable: true })
  ydop: number | null;

  @Column('real', { name: 'tdop', nullable: true })
  tdop: number | null;

  @Column('real', { name: 'vdop', nullable: true })
  vdop: number | null;

  @Column('real', { name: 'pdop', nullable: true })
  pdop: number | null;

  @Column('real', { name: 'gdop', nullable: true })
  gdop: number | null;

  @Column('real', { name: 'hdop', nullable: true })
  hdop: number | null;

  @Column('real', { name: 'eph', nullable: true })
  eph: number | null;

  @Column('real', { name: 'cno', nullable: true })
  cno: number | null;

  @Column('real', { name: 'heading', nullable: true })
  heading: number | null;

  @Column('integer', { name: 'clock', nullable: true })
  clock: number | null;

  @Column('real', { name: 'latitude', nullable: true })
  latitude: number | null;

  @Column('real', { name: 'longitude', nullable: true })
  longitude: number | null;

  @Column('real', { name: 'altitude', nullable: true })
  altitude: number | null;

  @Column('real', { name: 'speed', nullable: true })
  speed: number | null;

  @Column('integer', { name: 'time', nullable: true })
  time: number | null;

  @Column('integer', { name: 'frame_idx', nullable: true })
  frameIdx: number | null;

  @Column('integer', { name: 'system_time', nullable: true })
  systemTime: number | null;

  @Column('integer', { name: 'satellites_used', nullable: true })
  satellitesUsed: number | null;

  @Column('real', { name: 'dilution', nullable: true })
  dilution: number | null;

  @Column('integer', { name: 'created_at', nullable: true })
  createdAt: number | null;

  @Column('text', { name: 'ml_model_hash', nullable: true })
  mlModelHash: string | null;

  @Column('text', { name: 'ml_detections', nullable: true })
  mlDetections: string | null;

  @Column('integer', { name: 'ml_read_time', nullable: true })
  mlReadTime: number | null;

  @Column('integer', { name: 'ml_write_time', nullable: true })
  mlWriteTime: number | null;

  @Column('integer', { name: 'ml_inference_time', nullable: true })
  mlInferenceTime: number | null;

  @Column('integer', { name: 'ml_blur_time', nullable: true })
  mlBlurTime: number | null;

  @Column('integer', { name: 'ml_downscale_time', nullable: true })
  mlDownscaleTime: number | null;

  @Column('integer', { name: 'ml_upscale_time', nullable: true })
  mlUpscaleTime: number | null;

  @Column('integer', { name: 'ml_mask_time', nullable: true })
  mlMaskTime: number | null;

  @Column('integer', { name: 'ml_composite_time', nullable: true })
  mlCompositeTime: number | null;

  @Column('integer', { name: 'ml_load_time', nullable: true })
  mlLoadTime: number | null;

  @Column('integer', { name: 'ml_transpose_time', nullable: true })
  mlTransposeTime: number | null;

  @Column('integer', { name: 'ml_letterbox_time', nullable: true })
  mlLetterboxTime: number | null;

  @Column('integer', { name: 'ml_processed_at', nullable: true })
  mlProcessedAt: number | null;

  @Column('integer', { name: 'ml_grid', nullable: true })
  mlGrid: number | null;

  @Column('integer', { name: 'postponed', nullable: true, default: () => '0' })
  postponed: number | null;

  @Column('integer', {
    name: 'landmarks_processed',
    nullable: true,
    default: () => '1',
  })
  landmarksProcessed: number | null;

  @Column('integer', {
    name: 'orientation',
    nullable: true,
    default: () => '1',
  })
  orientation: number | null;

  @Column('text', { name: 'error', nullable: true })
  error: string | null;

  @Column('text', { name: 'version', nullable: true })
  version: string | null;

  @Column('integer', { name: 'dx', nullable: true, default: () => '0' })
  dx: number | null;

  @Column('real', {
    name: 'pos_confidence',
    nullable: true,
    default: () => '0',
  })
  posConfidence: number | null;

  @Column('text', { name: 'calib_M2', nullable: true })
  calibM2: string | null;

  @Column('text', { name: 'calib_D2', nullable: true })
  calibD2: string | null;

  @Column('real', { name: 'calib_fx', nullable: true, default: () => '0' })
  calibFx: number | null;

  @Column('real', { name: 'calib_fy', nullable: true, default: () => '0' })
  calibFy: number | null;

  @Column('real', { name: 'calib_cx', nullable: true, default: () => '0' })
  calibCx: number | null;

  @Column('real', { name: 'calib_cy', nullable: true, default: () => '0' })
  calibCy: number | null;

  @Column('text', { name: 'calib_R_rgb', nullable: true })
  calibRRgb: string | null;

  @Column('real', {
    name: 'calib_focal_length_px',
    nullable: true,
    default: () => '0',
  })
  calibFocalLengthPx: number | null;

  @Column('integer', { name: 'packed', nullable: true, default: () => '0' })
  packed: number | null;

  @Column('text', { name: 'name', nullable: true })
  name: string | null;

  @Column('real', {
    name: 'distance_traveled_m',
    nullable: true,
    default: () => '0',
  })
  distanceTraveledM: number | null;

  @Column('text', { name: 'metrics', nullable: true })
  metrics: string | null;

  @Column('text', { name: 'model_hashes', nullable: true })
  modelHashes: string | null;
}

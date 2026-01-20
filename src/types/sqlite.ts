export interface ImuRecord {
  id: number;
  time: number;
  system_time: number;
  acc_x: number;
  acc_y: number;
  acc_z: number;
  gyro_x: number;
  gyro_y: number;
  gyro_z: number;
  temperature: number;
  session: string;
}

export interface GnssRecord {
  system_time: number;
  utc_time: number;
  fix: string;
  ttff: number;
  latitude: number;
  longitude: number;
  altitude: number;
  speed: number;
  heading: number;
  dilution: number;
  satellites_seen: number;
  satellites_used: number;
  eph: number;
  cno: number;
  hdop: number;
  vdop: number;
  xdop: number;
  ydop: number;
  tdop: number;
  pdop: number;
  gdop: number;
  rf_jam_ind: number;
  session: string;
  time_resolved: number;
  gnss_fix_ok: number;
  pr_residuals_m: string;
  pos_confidence: number;
}

export interface GnssAuthRecord {
  id: number;
  buffer: string;
  buffer_message_num: number;
  buffer_hash: string;
  session_id: string;
  signature: string;
  system_time: number;
}

export interface MagnetometerRecord {
  system_time: number;
  mag_x: number;
  mag_y: number;
  mag_z: number;
}

export type FrameKmRecord = {
  fkm_id?: number;
  image_name: string;
  image_path?: string;
  dx?: number;
  acc_x: number;
  acc_y: number;
  acc_z: number;
  gyro_x: number;
  gyro_y: number;
  gyro_z: number;
  xdop: number;
  ydop: number;
  tdop: number;
  vdop: number;
  pdop: number;
  gdop: number;
  hdop: number;
  eph: number;
  cno?: number;
  pos_confidence?: number;
  clock?: number;
  latitude: number;
  longitude: number;
  altitude: number;
  speed: number;
  heading?: number;
  time: number;
  system_time: number;
  satellites_used: number;
  dilution: number;
  created_at?: number;
  hasImage?: boolean;
  ml_model_hash?: string;
  ml_detections?: string;
  ml_read_time?: number;
  ml_write_time?: number;
  ml_blur_time?: number;
  ml_inference_time?: number;
  ml_processed_at?: number;
  ml_downscale_time?: number;
  ml_upscale_time?: number;
  ml_mask_time?: number;
  ml_composite_time?: number;
  ml_load_time?: number;
  ml_transpose_time?: number;
  ml_letterbox_time?: number;
  ml_grid?: number;
  frame_idx?: number;
  postponed?: number;
  orientation?: number;
  error?: string;
  distance_traveled_m?: number;
  metrics?: string;
  model_hashes?: string;
  version?: string;
  calib_M2?: string;
  calib_D2?: string;
  calib_R_rgb?: string;
  calib_focal_length_px?: number;
  calib_fx?: number;
  calib_fy?: number;
  calib_cx?: number;
  calib_cy?: number;
};

export type ErrorRecord = {
  system_time: number;
  service_name: string;
  message: string;
};

export type FrameKM = FrameKmRecord[];

export type SensorRecord = (GnssRecord | ImuRecord | MagnetometerRecord) & {
  sensor: string;
};

export interface SensorQueryResponse {
  metadata: {
    device_id: string;
    dashcam: string;
  };
  sensordata: SensorRecord[];
}

export interface LaneCount {
  id: number;
  ts: number;
  image_name: string;
  cam_lat: number;
  cam_lon: number;
  count: number;
}

export interface GnssConciseRecord {
  id: number;
  system_time: string;
  utc_time: string;
  fix: string;
  latitude: number;
  longitude: number;
  altitude: number;
  speed: number;
  heading: number;
  satellites_seen: number;
  satellites_used: number;
  eph: number;
  hdop: number;
  vdop: number;
  xdop: number;
  ydop: number;
  tdop: number;
  pdop: number;
  gdop: number;
  rf_jam_ind: number;
  session: string;
  cno: number;
  time_resolved: number;
  gnss_fix_ok: number;
  ttff?: number;
  pr_residuals_m?: string;
  pos_confidence?: number;
  distance_traveled_m?: number;
}

export interface SensorAIEventRecord {
  id: number;
  system_time: string;
  gps_millis: number;
  session: string;
  event_type: string;
  message: string;
  lat_deg: number;
  lon_deg: number;
}

export interface VisionAIEventRecord {
  id: number;
  timestamp: string;
  latitude: number;
  longitude: number;
  event_name: string;
  event_data_json: string;
}

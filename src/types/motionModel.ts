import { ICameraFile } from 'types';
import { WifiClientSecurity } from './wifiClient';

export type Dilution = {
  xdop: number;
  ydop: number;
  pdop: number;
  hdop: number;
  vdop: number;
  tdop: number;
  gdop: number;
};

export type FrameKMOutput = {
  chunkName: string;
  metadata: FramesMetadata[];
  images: ICameraFile[];
};

export type GnssFilter = {
  hdop?: number;
  gdop?: number;
  pdop?: number;
  cep?: number;
  '3dLock': boolean;
  minSatellites: number;
  eph?: number;
  cno?: number;
};

export const UPLOAD_MODE_KEY = 'frameKmUploadMode';

export enum FrameKmUploadMode {
  WIFI = 'wifi',
  LTE = 'lte',
  APP = 'app',
}
export type SystemConfig = {
  DX: number;
  GnssFilter: GnssFilter;
  Privacy: {
    numThreads?: number;
    confThreshold?: number;
    iouThreshold?: number;
  };
  MaxPendingTime: number;
  isCornerDetectionEnabled: boolean;
  isLightCheckDisabled: boolean;
  isTripTrimmingEnabled: boolean;
  TrimDistance: number;
  lastTrimmed: number;
  isInitialised: boolean;
  lastTimeIterated?: number;
  FrameKmLengthMeters: number;
  isDebugLogEnabled: boolean;
  isGyroCalibrationEnabled: boolean;
  isAccelerometerCalibrationEnabled: boolean;
  privacyRadius?: number;
  ChanceOfGnssAuthCheck?: number;
  modelHashes?: Record<string, string>;
  PrivacyModelPath?: string;
  PrivacyModelHash?: string;
  PrivacyConfThreshold?: number;
  PrivacyNmsThreshold?: number;
  PrivacyNumThreads?: number;
  SpeedToIncreaseDx?: number;
  HdcSwappiness?: number;
  HdcsSwappiness?: number;
  BeeSwappiness?: number;
  isProcessingEnabled?: boolean;
  isBrokenImageFixForHdcsEnabled?: boolean;
  isEndToEndTestingEnabled?: boolean;
  isUSBRecordingEnabled?: boolean;
  isLowPowerModeEnabled?: boolean;
  pluginsLocked?: boolean;
  frameKmUploadMode?: FrameKmUploadMode;
};

export type PrivateSystemConfig = {
  wifiClientSettings?: {
    ssid: string;
    password: string;
    enabled: boolean;
    security: WifiClientSecurity;
    freq: number;
  };
};

export type GNSS = {
  utc_time: string;
  systemtime: string;
  longitude: number;
  latitude: number;
  height: number;
  heading: number;
  speed: number;
  ecef?: {
    velocity: [number, number, number];
    velocityAccel: number;
    position: [number, number, number];
    positionAccel: number;
  };
  satellites: {
    seen: number;
    used: number;
  };
  fix: string;
  dilution?: number;
  // flags: [number, number, number];
  dop?: Dilution;
  eph?: number;
  cno?: number;
  pos_confidence?: number;
};

export interface IMU {
  accel: {
    x: number;
    y: number;
    z: number;
  };
  gyro: {
    x: number;
    y: number;
    z: number;
  };
  temp: number;
  time: string;
}

export type LatLon = { latitude: number; longitude: number };

export type GnssMetadata = Dilution & {
  lat: number;
  lon: number;
  alt: number;
  speed: number;
  t: number;
  systemTime?: number;
  satellites: number;
  dilution: number;
  eph: number;
  cno?: number;
  pos_confidence?: number;
};

export type ImuMetadata = {
  accelerometer: IXYZPoint[];
  magnetometer: IXYZPoint[];
  gyroscope: IXYZPoint[];
};

export type YawData = {
  systemtime: number;
  yaw: number;
};

export interface IXYZPoint {
  ts: number;
  x: number;
  y: number;
  z: number;
}

export type CurveData = {
  lat: number;
  lon: number;
  alt: number;
  v: number;
};

export type FramesMetadata = GnssMetadata & {
  frameKm?: string;
  bytes?: number;
  name?: string;
  acc_x: number;
  acc_y: number;
  acc_z: number;
  gyro_x: number;
  gyro_y: number;
  gyro_z: number;
  hasImage?: boolean;
};
// detections: class, box (4 numbers), confidence
export type DetectionsData = [string, number, number, number, number, number];
// landmarks: [ map_feature_id, lat, lon, alt, azimuth, width, height, class_id, box (4 numbers), confidence, model_hash] , ... , [ ... ] ]
export type LandmarksData = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
];

export type LandmarkAttributes = Record<number, Record<string, any>>;

export type DetectionsByFrame = Record<string, DetectionsData[]>;
export type LandmarksByFrame = Record<string, LandmarksData[]>;
export type LandmarkAttributesByFrame = Record<string, LandmarkAttributes>;

export type Landmark = {
  id: number;
  map_feature_id: number;
  framekm_id: number;
  ts: number;
  image_name: string;
  lat: number;
  lon: number;
  alt: number;
  azimuth: number;
  width: number;
  height: number;
  class_id: number;
  class_label: string;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  confidence: number;
  pos_confidence: number;
  depth_confidence: number;
  depth_azimuth: number;
  speed_label: number;
  speed_label_conf: number;
  cam_lat?: number;
  cam_lon?: number;
  cam_heading?: number;
  rowid?: number;
  model_hash?: string;
};

export type MapFeature = {
  id: number;
  lat: number;
  lon: number;
  alt: number;
  azimuth: number;
  width: number;
  height: number;
  class_id: number;
  class_label: string;
  rowid?: number;
  pos_confidence?: number;
  depth_confidence?: number;
  attributes?: LandmarkAttributes;
  observedFrameIndexes?: number[];
};

export type MapFeaturePositionContext = {
  latitude: number;
  longitude: number;
  altitude: number;
  estimated_speed: number;
  eph: number;
};

export type MergedLandmark = Landmark & {
  mf_lat: number;
  mf_lon: number;
  mf_alt: number;
  mf_azimuth: number;
  mf_width: number;
  mf_height: number;
  mf_pos_confidence?: number;
  attributes?: Record<string, any>;
  mf_attributes?: Record<string, any>;
};

export type MotionModelCursor = {
  gnssFilePath: string;
  imuFilePath: string;
};

export interface ILandmarkDetectionTrimmed {
  _id: string;
  observedFrameIndexes: number[];
  lon: number;
  lat: number;
  azimuth: number;
  classId: number;
  labelConfidence?: number;
  modelHash?: string;
  attributes: LandmarkAttributes[];
}

export type DiskUsage = {
  gps?: number;
  frameKm?: number;
  frameKmShort?: number;
  imu?: number;
  metadata?: number;
  ml?: number;
  pic?: number;
  total?: number;
};

export type FrameKMTelemetry = {
  systemtime: number;
  width?: number;
  height?: number;
  lat?: number;
  lon?: number;
  accel_x?: number;
  accel_y?: number;
  accel_z?: number;
  gyro_x?: number;
  gyro_y?: number;
  gyro_z?: number;
  disk_used?: DiskUsage;
};

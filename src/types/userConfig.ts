export interface UserConfig {
  allowLogsOverLTE?: boolean | string;
  isHereUser?: boolean | string;
  targetHerePlugin?: {
    version: number;
    url: string;
    hash: string;
  };
}

export interface UserConfigUpdateListener {
  (userConfig: UserConfig): Promise<void>;
}

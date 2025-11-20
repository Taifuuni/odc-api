export interface UserConfig {
  allowLogsOverLTE?: boolean | string;
  isUserPluginUser?: boolean | string;
  targetUserPlugin?: {
    version: number;
    url: string;
    hash: string;
  };
}

export interface UserConfigUpdateListener {
  (userConfig: UserConfig): Promise<void>;
}

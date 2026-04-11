import { PluginConfig } from 'services/pluginService';

export interface UserConfig {
  allowLogsOverLTE?: boolean | string;
  isUserPluginUser?: boolean | string;
  targetUserPlugin?: {
    version: number;
    url: string;
    hash: string;
  };
  plugins?: PluginConfig[];
  enableBkForAll?: boolean | string;
  enableBkCountryGating?: boolean | string;
}

export interface UserConfigUpdateListener {
  (userConfig: UserConfig): Promise<void>;
}

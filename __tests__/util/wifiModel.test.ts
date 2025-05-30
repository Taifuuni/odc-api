import * as wifiModel from '../../src/util/wifiModel';
import fs from 'fs/promises';

jest.mock('fs/promises');

describe('wifiModel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should return true if LTE file exists and contains none', () => {
    jest.spyOn(fs, 'readFile').mockResolvedValue('none');
    expect(wifiModel.isWifiDevice()).resolves.toBe(true);
    expect(fs.readFile).toHaveBeenCalledWith(
      wifiModel.DEVICE_LTE_CAPABILITY_FILE,
      'utf8',
    );
  });
  it('should return false if LTE file does not exist', () => {
    jest.spyOn(fs, 'readFile').mockRejectedValue(new Error('File not found'));
    expect(wifiModel.isWifiDevice()).resolves.toBe(false);
    expect(fs.readFile).toHaveBeenCalledWith(
      wifiModel.DEVICE_LTE_CAPABILITY_FILE,
      'utf8',
    );
  });
  it('should return false if LTE file exists but does not contain none', () => {
    jest.spyOn(fs, 'readFile').mockResolvedValue('some_other_value');
    expect(wifiModel.isWifiDevice()).resolves.toBe(false);
    expect(fs.readFile).toHaveBeenCalledWith(
      wifiModel.DEVICE_LTE_CAPABILITY_FILE,
      'utf8',
    );
  });
});

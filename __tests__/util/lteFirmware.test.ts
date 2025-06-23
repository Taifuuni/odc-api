import { updateIsValid, versionFromUrl } from '../../src/util/lteFirmware';

const TARGET_FIRMWARE_VERSION = '5.6.7';
const NEWER_FIRMWARE_VERSION = '6.0.0';
const OLDER_FIRMWARE_VERSION = '5.0.0';

const LOGGED_IN = true;
const NOT_LOGGED_IN = false;

describe('updateIsValid', () => {
  it('should allow a rollback when logged in', () => {
    expect(
      updateIsValid(TARGET_FIRMWARE_VERSION, NEWER_FIRMWARE_VERSION, LOGGED_IN),
    ).toBe(true);
  });
  it('should not allow a rollback when not logged in', () => {
    expect(
      updateIsValid(
        TARGET_FIRMWARE_VERSION,
        NEWER_FIRMWARE_VERSION,
        NOT_LOGGED_IN,
      ),
    ).toBe(false);
  });
  it('should allow a forward update in both logged in and logged out cases', () => {
    expect(
      updateIsValid(TARGET_FIRMWARE_VERSION, OLDER_FIRMWARE_VERSION, LOGGED_IN),
    ).toBe(true);
    expect(
      updateIsValid(
        TARGET_FIRMWARE_VERSION,
        OLDER_FIRMWARE_VERSION,
        NOT_LOGGED_IN,
      ),
    ).toBe(true);
  });
  it('should not allow an update to the same version', () => {
    expect(
      updateIsValid(
        TARGET_FIRMWARE_VERSION,
        TARGET_FIRMWARE_VERSION,
        LOGGED_IN,
      ),
    ).toBe(false);
    expect(
      updateIsValid(
        TARGET_FIRMWARE_VERSION,
        TARGET_FIRMWARE_VERSION,
        NOT_LOGGED_IN,
      ),
    ).toBe(false);
  });
  it('should throw an error on invalid version', () => {
    expect(() =>
      updateIsValid('invalid-version', OLDER_FIRMWARE_VERSION, LOGGED_IN),
    ).toThrow(Error);
    expect(() =>
      updateIsValid('invalid-version', OLDER_FIRMWARE_VERSION, NOT_LOGGED_IN),
    ).toThrow(Error);
  });
});

const TARGET_FIRMWARE_VERSION_HYPHENATED = TARGET_FIRMWARE_VERSION.replace(
  /\./g,
  '-',
);
const FULL_UPDATE_URL = `https://dashcam-firmware.s3.amazonaws.com/bee/2025-06-06_${TARGET_FIRMWARE_VERSION_HYPHENATED}.raucb`;
const DELTA_UPDATE_URL = `https://dashcam-firmware.s3.amazonaws.com/beedelta/5-0-0_to_${TARGET_FIRMWARE_VERSION_HYPHENATED}.raucb`;

describe('versionFromUrl', () => {
  it('should extract version from full update URL', () => {
    expect(versionFromUrl(FULL_UPDATE_URL)).toBe(TARGET_FIRMWARE_VERSION);
  });

  it('should extract version from delta update URL', () => {
    expect(versionFromUrl(DELTA_UPDATE_URL)).toBe(TARGET_FIRMWARE_VERSION);
  });

  it('should throw an error for invalid URLs', () => {
    expect(() => versionFromUrl('invalid-url')).toThrow(Error);
  });
});

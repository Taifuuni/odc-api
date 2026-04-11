import { IService } from '../types';
import { Instrumentation } from 'util/instrumentation';
import { isBKEnabled } from 'util/gnssAuth';
import { getConfig, setConfig } from 'sqlite/config';
import {
  USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY,
  WAS_BK_AUTO_ENABLED_CONFIG_KEY,
} from 'util/bkutils';
import { PluginState, setPluginState } from 'sqlite/plugins';
import { BEEKEEPER_PLUGIN } from 'config/bee';
import { fetchGNSSLatestSample, isGpsLock } from './heartBeat';
import { checkIfPointBelongsToConsentCountries } from 'util/gnss';
import { UserConfig, UserConfigUpdateListener } from 'types/userConfig';

// Module-level flag state, hydrated from the cloud-delivered UserConfig via
// the listener below. `enableBkCountryGating` defaults to true (safer failure
// mode — a server that forgets to send the key should still gate by country).
let enableBkForAll = false;
let enableBkCountryGating = true;

// Set to true after the service has made a terminal auto-enable decision for
// this boot. Reset on process restart. Not set when the master flag is off
// (we want cloud flips to take effect on the very next tick, no reboot).
let bkAutoEnableCheckFinished = false;

const isFlagTrue = (value: boolean | string | undefined): boolean =>
  value === true || value === 'true';

// enableBkCountryGating defaults to true (safer). Only return false if the
// server explicitly sent a falsy value.
const isCountryGatingOn = (value: boolean | string | undefined): boolean =>
  value !== false && value !== 'false';

export const autoEnableBkOnUserConfigUpdated: UserConfigUpdateListener = async (
  userConfig: UserConfig,
) => {
  enableBkForAll = isFlagTrue(userConfig.enableBkForAll);
  enableBkCountryGating = isCountryGatingOn(userConfig.enableBkCountryGating);
  console.log(
    `AutoEnableBk - flags updated: enableBkForAll=${enableBkForAll}, enableBkCountryGating=${enableBkCountryGating}`,
  );
};

// Exposed so the /beekeeper/autoEnableState route can read the current master
// flag without duplicating the UserConfig parsing logic.
export const isBkForAllEnabled = () => enableBkForAll;
export const isBkCountryGatingOn = () => enableBkCountryGating;

const enableBkPluginAndInstrument = async (reason: string) => {
  const currentbkState = await isBKEnabled();
  const wasBKAutoEnabled =
    (await getConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY)) ?? false;
  // Guard against flag cycling (on → off → on) re-enabling after the user
  // explicitly disabled BK via /disablePlugin.
  const userDisabledBK = await getConfig(
    USER_DISABLED_BK_AFTER_AUTO_ENABLED_CONFIG_KEY,
  );
  if (
    currentbkState === false &&
    wasBKAutoEnabled === false &&
    !userDisabledBK
  ) {
    console.log(`AutoEnableBk - enabling BK plugin (${reason})`);
    await setPluginState(BEEKEEPER_PLUGIN, PluginState.ENABLED);
    await setConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY, true);
    Instrumentation.add({
      event: 'DashcamBkAutoEnabled',
      message: JSON.stringify({
        currentbkState,
        reason,
        enableBkCountryGating,
      }),
    });
  }
};

export const AutoEnableBkService: IService = {
  execute: async () => {
    try {
      // Reconciler: when the master flag is off, unwind any prior auto-enable.
      // Idempotent — a no-op if we never enabled. Resetting
      // bkAutoEnableCheckFinished here ensures a later flag flip on → off → on
      // re-runs the enable decision on the next tick without a reboot.
      if (!enableBkForAll) {
        const wasBKAutoEnabled =
          (await getConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY)) ?? false;
        if (wasBKAutoEnabled === true) {
          console.log(
            'AutoEnableBk - master flag off, unwinding prior auto-enable',
          );
          await setPluginState(BEEKEEPER_PLUGIN, PluginState.DISABLED);
          await setConfig(WAS_BK_AUTO_ENABLED_CONFIG_KEY, false);
          bkAutoEnableCheckFinished = false;
          Instrumentation.add({
            event: 'DashcamBkAutoDisabled',
            message: JSON.stringify({
              reason: 'config enableBkForAll disabled',
              enableBkCountryGating,
            }),
          });
        }
        return;
      }

      if (bkAutoEnableCheckFinished) {
        return;
      }

      // Country gating off → auto-enable immediately, no GPS lock required.
      if (!enableBkCountryGating) {
        await enableBkPluginAndInstrument('master flag on, no country gating');
        bkAutoEnableCheckFinished = true;
        return;
      }

      // Country gating on → need GPS lock before we can check the polygon.
      const gnssSample = await fetchGNSSLatestSample();
      if (!isGpsLock(gnssSample)) {
        console.log('AutoEnableBk - No GPS lock, retrying next tick');
        return;
      }

      const { latitude: lat, longitude: lon } = gnssSample;
      if (!checkIfPointBelongsToConsentCountries(lat, lon)) {
        console.log(
          `AutoEnableBk - Location (${lat}, ${lon}) not in consent countries, skipping`,
        );
        Instrumentation.add({
          event: 'DashcamBkAutoEnableSkipped',
          message: JSON.stringify({
            lat,
            lon,
            reason: 'outside consent countries',
          }),
        });
        bkAutoEnableCheckFinished = true;
        return;
      }

      await enableBkPluginAndInstrument(`in consent country (${lat}, ${lon})`);
      bkAutoEnableCheckFinished = true;
    } catch (e: unknown) {
      console.log('AutoEnableBk - error in execute()', e);
    }
  },
  interval: 60 * 1000, // every minute
};

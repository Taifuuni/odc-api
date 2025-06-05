import * as fkms from '../../src/services/getFrameKmsService';
import { LteFkmStatus } from '../../src/services/getFrameKmsService';
import { mockMetadata, TestMetadataFormat } from './mockMetadata';
import { CONFIG_PATH } from 'config/bee';
import { DB_KEY } from 'sqlite';
import { CameraType } from 'types';
import { basename } from 'path';

const CONNECT_SID = 'connect.sid=<REMOVED>';

jest.setTimeout(40000);

let mockFrameKmFs: Record<string, TestMetadataFormat | Buffer> = {};
function createMockFs(mockMetadataList: TestMetadataFormat[]) {
  const result: Record<string, TestMetadataFormat | Buffer> = {};
  for (const metadata of mockMetadataList) {
    result[metadata.bundle.name + '.json'] = metadata;
    result[metadata.bundle.name] = Buffer.alloc(metadata.bundle.size);
  }
  mockFrameKmFs = result;
}

function mockGetFs() {
  return mockFrameKmFs;
}

const mockConfigPath = CONFIG_PATH;
const mockDBKey = DB_KEY.ODC_API;
const mockCameraType = CameraType.Bee;
const mockBasename = basename;
jest.mock('fs', () => ({
  mkdirSync: jest.fn(),
  existsSync: jest.fn(() => {
    return true;
  }),
  exists: jest.fn((filename: string, callback: (exists: boolean) => void) => {
    callback(true);
  }),
  readFileSync: jest.fn((filename: string) => {
    if (filename === mockConfigPath) {
      return JSON.stringify({
        [mockDBKey]: ':memory:',
      });
    }
  }),

  promises: {
    readFile: jest.fn(async (filename: string) => {
      filename = filename.split('/').pop() as string;
      console.log('reading file', filename);
      const mockFs = mockGetFs();
      if (mockFs[filename]) {
        if (filename.endsWith('.json')) {
          return JSON.stringify(mockFs[filename]);
        } else {
          return mockFs[filename];
        }
      }
      const error = new Error(`no such file or directory ${filename}`);
      (error as any).code = 'ENOENT';
      throw error;
    }),
    unlink: jest.fn(async (filename: string) => {
      console.log('unlinking', filename);
      const mockFs = mockGetFs();
      delete mockFs[mockBasename(filename)];
    }),
    stat: jest.fn(async (filename: string) => {
      return { size: 1000 };
    }),
  },
}));

jest.mock('../../src/util/sensor.ts', () => ({
  ...jest.requireActual('../../src/sqlite/index'),
  getCameraType: jest.fn(() => mockCameraType),
}));

// fake calling globSync('*') in the framekm/ folder
jest.mock('glob', () => ({
  globSync: jest.fn(() => {
    return Object.keys(mockFrameKmFs).filter(filename =>
      filename.endsWith('.json'),
    );
  }),
}));

jest.mock('../../src/util/lte', () => ({
  ...jest.requireActual('../../src/util/lte'),
  isLTEServiceEnabled: jest.fn(() => true),
  uploadLogIfIntervalPassed: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('../../src/util/instrumentation', () => ({
  ...jest.requireActual('../../src/util/instrumentation'),
  Instrumentation: {
    add: jest.fn((event: any) => {
      console.log('instrumentation', JSON.stringify(event));
    }),
  },
}));

// NOTE: requires modifying getDbPath to return ':memory:' in sqlite/index.ts
describe('getFrameKmsService', () => {
  it('should upload framekms', async () => {
    await createMockFs([mockMetadata[0]]);
    await fkms.GetFrameKmsService.execute();
    await fkms.passCookieToStorage(CONNECT_SID);

    const fkmName = mockMetadata[0].bundle.name;
    const all_states = [
      JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}'),
    ];
    for (let i = 0; i < 10; i++) {
      await fkms.GetFrameKmsService.execute();
      console.log('framekms', await fkms.getLTEUploadStatus());
      const new_state = JSON.parse(
        (await fkms.fkmStorage.getItem(fkmName)) || '{}',
      );
      all_states.push(new_state);
    }

    expect(
      all_states.some(state => state?.status === LteFkmStatus.REQUEST_SUCCESS),
    ).toBe(true);
    expect(
      all_states.some(state => state?.status === LteFkmStatus.UPLOAD_SUCCESS),
    ).toBe(true);
    expect(
      all_states.some(state => state?.status === LteFkmStatus.COMMIT_SUCCESS),
    ).toBe(true);
  });

  it('should reject framekms with bad metadata', async () => {
    await createMockFs([mockMetadata[1]]);
    await fkms.GetFrameKmsService.execute();
    await fkms.passCookieToStorage(CONNECT_SID);

    // This will cause JSON parse to fail
    mockGetFs()[mockMetadata[1].bundle.name + '.json'] =
      undefined as unknown as TestMetadataFormat;

    const fkmName = mockMetadata[1].bundle.name;
    const all_states = [
      JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}'),
    ];
    for (let i = 0; i < 10; i++) {
      await fkms.GetFrameKmsService.execute();
      const new_state = await fkms.fkmStorage.getItem(fkmName);
      console.log('framekms', new_state);
      all_states.push(JSON.parse(new_state || '{}'));
    }
    console.log('all_states', JSON.stringify(all_states));
    // expect the status to never reach REQUEST_SUCCESS and the framekm to be deleted
    expect(
      all_states.every(
        state => JSON.stringify(state) !== LteFkmStatus.REQUEST_SUCCESS,
      ),
    ).toBe(true);
    expect(
      mockFrameKmFs[mockMetadata[1].bundle.name + '.json'],
    ).toBeUndefined();
    expect(mockFrameKmFs[mockMetadata[1].bundle.name]).toBeUndefined();
  });

  it('should reject framekms with bad data', async () => {
    await createMockFs([mockMetadata[1]]);
    await fkms.GetFrameKmsService.execute();
    await fkms.passCookieToStorage(CONNECT_SID);

    const fkmName = mockMetadata[1].bundle.name;
    const all_states = [
      JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}'),
    ];
    for (let i = 0; i < 10; i++) {
      await fkms.GetFrameKmsService.execute();
      const new_state = await fkms.fkmStorage.getItem(fkmName);
      console.log('framekms', new_state);
      all_states.push(JSON.parse(new_state || '{}'));
    }
    console.log('all_states', JSON.stringify(all_states));
    // expect the status to never reach REQUEST_SUCCESS and the framekm to be deleted
    expect(all_states.every(state => JSON.stringify(state) === '{}')).toBe(
      true,
    );
    expect(
      mockFrameKmFs[mockMetadata[1].bundle.name + '.json'],
    ).toBeUndefined();
    expect(mockFrameKmFs[mockMetadata[1].bundle.name]).toBeUndefined();
  });

  it('should reset the framekm state after a bad upload request', async () => {
    await createMockFs([mockMetadata[0]]);
    await fkms.GetFrameKmsService.execute();
    await fkms.passCookieToStorage(CONNECT_SID);

    const fkmName = mockMetadata[0].bundle.name;
    const all_states = [
      JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}'),
    ];
    for (let i = 0; i < 5; i++) {
      await fkms.GetFrameKmsService.execute();
      const new_state = JSON.parse(
        (await fkms.fkmStorage.getItem(fkmName)) || '{}',
      );
      console.log('framekms', new_state);

      // Sabotage the request step to force an error
      if (new_state.status === LteFkmStatus.REQUEST_SUCCESS) {
        console.log('sabotaging request', new_state!.signedContentUrls[0]);
        new_state.signedContentUrls[0] =
          new_state.signedContentUrls[0] + 'nonsense';
        await fkms.fkmStorage.setItem(fkmName, JSON.stringify(new_state));
      }
      all_states.push(new_state);
    }
    console.log('all_states', JSON.stringify(all_states));
    // expect the status to never reach UPLOAD_SUCCESS
    expect(
      all_states.some(state => state?.status === LteFkmStatus.REQUEST_SUCCESS),
    ).toBe(true);
    expect(
      all_states.every(state => state?.status !== LteFkmStatus.UPLOAD_SUCCESS),
    ).toBe(true);
  });

  it('should delete the metadata if the framekm is not found', async () => {
    await fkms.GetFrameKmsService.execute(); // need to initialize db
    await createMockFs([mockMetadata[0]]);
    await fkms.passCookieToStorage(CONNECT_SID);

    // hack: remove the framekm manually
    delete mockFrameKmFs[mockMetadata[0].bundle.name];
    expect(mockFrameKmFs[mockMetadata[0].bundle.name + '.json']).toBeDefined();

    await fkms.GetFrameKmsService.execute();
    // should now be in REQUEST_SUCCESS state
    const fkmName = mockMetadata[0].bundle.name;
    const state = JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}');
    expect(state.status).toBe(LteFkmStatus.REQUEST_SUCCESS);

    await fkms.GetFrameKmsService.execute();
    // Framekm entry should be removed
    const state2 = JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}');
    expect(state2.status).toBeUndefined();

    expect(
      mockFrameKmFs[mockMetadata[0].bundle.name + '.json'],
    ).toBeUndefined();
  });

  it('should delete the framekm if the metadata is not found', async () => {
    await fkms.GetFrameKmsService.execute();
    await createMockFs([mockMetadata[0]]);
    await fkms.passCookieToStorage(CONNECT_SID);

    // hack: remove the metadata manually
    delete mockFrameKmFs[mockMetadata[0].bundle.name + '.json'];
    // hack: force to init state, because otherwise it will skip straight from init to request in one step
    fkms.fkmStorage.setItem(
      mockMetadata[0].bundle.name,
      JSON.stringify({ status: LteFkmStatus.INIT }),
    );

    expect(mockFrameKmFs[mockMetadata[0].bundle.name]).toBeDefined();

    await fkms.GetFrameKmsService.execute();

    // Framekm entry should be removed
    const fkmName = mockMetadata[0].bundle.name;
    const state = JSON.parse((await fkms.fkmStorage.getItem(fkmName)) || '{}');
    expect(state.status).toBeUndefined();

    expect(mockFrameKmFs[mockMetadata[0].bundle.name]).toBeUndefined();
  });
});

import * as fkms from '../../src/services/getFrameKmsService';
import { mockMetadata } from './mockMetadata';
jest.setTimeout(30000)

function createMockFs() {
    const result: Record<string, any> = {};
    for (const metadata of mockMetadata) {
        result[metadata.bundle.name + '.json'] = metadata;
        result[metadata.bundle.name] = Buffer.alloc(metadata.bundle.size);
    }
    return result;
}

const mockFrameKmFs = createMockFs();

jest.mock('fs', () => ({
    readFileSync: jest.fn((filename: string) => {
        filename = filename.split('/').pop() as string;
        console.log('reading file', filename);
        if (mockFrameKmFs[filename]) {
            if (filename.endsWith('.json')) {
                return JSON.stringify(mockFrameKmFs[filename]);
            } else {
                return mockFrameKmFs[filename];
            }
        }
        return 'not found';
    }),
    mkdirSync: jest.fn(),
    unlinkSync: jest.fn((filename: string) => {
        console.log('unlinking', filename);
        delete mockFrameKmFs[filename];
    }),
    existsSync: jest.fn(() => {
        return true;
    }),
    exists: jest.fn((filename: string, callback: (exists: boolean) => void) => {
        callback(true);
    }),
}));

jest.mock('sqlite/config', () => {
    return {
        getConfig: jest.fn().mockReturnValue(true),
    };
})

// fake calling globSync('*') in the framekm/ folder
jest.mock('glob', () => ({
    globSync: jest.fn(() => {
        return Object.keys(mockFrameKmFs).filter((filename) => !filename.endsWith('.json'));
    })
}))

// NOTE: requires modifying getDbPath to return ':memory:' in sqlite/index.ts
describe('getFrameKmsService', () => {
  it('should upload framekms', async () => {

    await fkms.GetFrameKmsService.execute();
    await fkms.passCookieToStorage('connect.sid=<REMOVED>');

    for (let i = 0; i < 10; i++) {
        await fkms.GetFrameKmsService.execute();
        console.log('framekms', await fkms.getLTEUploadStatus());
    }
  });
});

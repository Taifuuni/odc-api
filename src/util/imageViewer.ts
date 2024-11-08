import { FRAMES_ROOT_FOLDER, TMP_PUBLIC_FOLDER } from '../config';
import { exec } from 'child_process';
import { promisify } from 'util';
import { getDateFromUnicodeTimestamp } from './index';
import path from 'path';

const execAsync = promisify(exec);

export const tmpFrameName = 'cam0pipe.jpg';

export interface LatestImageMetadata {
  path: string;
  date: number;
  name: string;
}

export const getLatestImageMetadata =
  async (): Promise<LatestImageMetadata> => {
    const { stdout } = await execAsync(
      `ls -t ${FRAMES_ROOT_FOLDER}/*.jpg | head -2`,
      {
        encoding: 'utf-8',
      },
    );

    const names = stdout.split('\n');
    let filename = names[0];
    if (filename === tmpFrameName && names.length > 1) {
      filename = names[1];
    }

    filename = filename.split('/').pop() || '';
    const finalFolder = path.join(
      path.dirname(TMP_PUBLIC_FOLDER),
      path.basename(FRAMES_ROOT_FOLDER),
    );
    return {
      path: finalFolder + '/' + filename,
      name: filename,
      date: getDateFromUnicodeTimestamp(filename).getTime(),
    };
  };

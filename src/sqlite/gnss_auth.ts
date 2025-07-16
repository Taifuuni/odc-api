import { readFileSync } from 'fs';
import { getAsync, getSensorDb } from './index';
import { GnssAuthRecord } from 'types/sqlite';
import { convertTimestampToDbFormat } from 'util/index';

export const fetchGnssAuthLogsByTime = async (
  from: number,
  to?: number,
  limit?: number,
): Promise<GnssAuthRecord[]> => {
  let query = `SELECT * FROM gnss_auth WHERE system_time > ?`;
  const args = [convertTimestampToDbFormat(from)];

  if (to) {
    query += ` AND system_time < ?`;
    args.push(convertTimestampToDbFormat(to));
  }

  if (limit) {
    query += ` LIMIT ?`;
    args.push(String(limit));
  }

  const db = await getSensorDb();
  return new Promise(resolve => {
    db.all(query, args, (err: unknown, rows: GnssAuthRecord[]) => {
      if (err) {
        console.log(err);
        resolve([]);
      } else {
        resolve(
          rows
            .filter(r => r)
            .map(r => {
              r.system_time = new Date(r.system_time + 'Z').getTime();
              console.log(`got gnss auth for time ${r.system_time}`);
              return r;
            }),
        );
      }
    });
  });
};

export const fetchLastNGnssAuthRecords = async (
  n: number,
): Promise<GnssAuthRecord[]> => {
  const query = `SELECT * FROM gnss_auth ORDER BY id DESC LIMIT ?`;
  const db = await getSensorDb();
  return new Promise((resolve, reject) => {
    db.all(query, [n], (err: unknown, rows: GnssAuthRecord[]) => {
      if (err) {
        console.log(err);
        reject([]);
      } else {
        resolve(rows);
      }
    });
  });
};

export const getGnssAuthCredentials = async () => {
  let gnssAuth = [];

  try {
    gnssAuth = (await getAsync(
      'SELECT buffer, buffer_hash, gnss_session_id, signature FROM gnss_auth ORDER BY id DESC LIMIT 1',
      [],
      await getSensorDb(),
    )) as any[];
  } catch (e) {
    console.error('Error fetching gnss auth data:', e);
  }

  if (gnssAuth.length === 0) {
    console.log('GNSS Auth - No gnss auth data found');
    return;
  }

  if (
    gnssAuth[0].buffer === null ||
    gnssAuth[0].buffer_hash === null ||
    gnssAuth[0].session_id === null ||
    gnssAuth[0].signature === null
  ) {
    console.log('GNSS Auth - Missing gnss auth data fields');
    return;
  }

  const gnssAuthPublicKeyPem = readFileSync(
    '/data/keys/gnss_auth_pubkey.pem',
    'utf8',
  );
  const base64PublicKey = Buffer.from(gnssAuthPublicKeyPem, 'utf8').toString(
    'base64',
  );

  return {
    gnssAuthPublicKey: base64PublicKey,
    gnssAuthSignature: gnssAuth[0].signature,
    gnssAuthSessionId: gnssAuth[0].gnss_session_id,
    gnssAuthBuffer: gnssAuth[0].buffer,
    gnssAuthBufferHash: gnssAuth[0].buffer_hash,
  };
};

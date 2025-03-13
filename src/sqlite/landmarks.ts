import { Landmark, MapFeature, MergedLandmark } from 'types/motionModel';
import { getAsync, getDb } from './index';


export const fetchLandmarksWithMapFeatureData = async (frameKmId: number): Promise<MergedLandmark[]> => {
    const query = `SELECT landmarks.*, map_features.lat as mf_lat, map_features.lon as mf_lon, map_features.alt as mf_alt, map_features.azimuth as mf_azimuth, map_features.width as mf_width, map_features.height as mf_height, map_features.pos_confidence as mf_pos_confidence FROM landmarks JOIN map_features ON landmarks.map_feature_id = map_features.id WHERE landmarks.framekm_id = ?`;
    try {
        const rows = await getAsync(query, [frameKmId]);
        return rows as MergedLandmark[];
      } catch (error) {
        console.error('Error fetching merged landmarks:', error);
        return [];
      }
}

export const fetchMapFeaturesByFrameKmId = async (frameKmId: number): Promise<MapFeature[]> => {
    const query = `
        SELECT DISTINCT map_features.*
        FROM map_features
        JOIN landmarks ON landmarks.map_feature_id = map_features.id
        WHERE landmarks.framekm_id = ?
    `;
    try {
        const rows = await getAsync(query, [frameKmId]);
        return rows as MapFeature[];
    } catch (error) {
        console.error('Error fetching map features:', error);
        return [];
    }
}

export const checkIfLandmarksReady = async (frameKmId: number): Promise<boolean> => {
    // check if all landmarks related to framekm_id got map_feature_id assigned
    const query = `SELECT COUNT(*) as count FROM landmarks WHERE framekm_id = ? AND map_feature_id IS NULL`;
    const args = [frameKmId];
    const db = await getDb();
    return new Promise((resolve) => {
        db.get(query, args, (err: unknown, row: { count: number }) => {
            if (err) {
                console.log(err);
                resolve(false);
            } else {
                resolve(row.count === 0);
            }
        });
    });
}

export const fetchLastLandmark = async (): Promise<Landmark | undefined> => {
    const query = `SELECT rowid, * FROM landmarks ORDER BY id DESC LIMIT 1`;
    const db = await getDb();
    return new Promise((resolve) => {
        db.get(query, (err: unknown, row: Landmark) => {
            if (err) {
                console.log(err);
                resolve(undefined);
            } else {
                resolve(row);
            }
        });
    });
}

export const fetchLastMapFeature = async (): Promise<MapFeature | undefined> => {
    const query = `SELECT rowid, * FROM map_features ORDER BY id DESC LIMIT 1`;
    const db = await getDb();
    return new Promise((resolve) => {
        db.get(query, (err: unknown, row: MapFeature) => {
            if (err) {
                console.log(err);
                resolve(undefined);
            } else {
                resolve(row);
            }
        });
    });
}

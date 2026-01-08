import { Request, Response, NextFunction } from 'express';
import { updateCurrentApiCount } from 'services/pluginStatsUploadService';

export interface RequestWithTrackForLogging extends Request {
  trackForLogging?: boolean;
}

export const trackForLogging = (
  req: RequestWithTrackForLogging,
  res: Response,
  next: NextFunction,
) => {
  req.trackForLogging = true;
  res.on('finish', async () => {
    updateCurrentApiCount(req.originalUrl, res.statusCode, 1);
  });
  next();
};

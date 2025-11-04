import { Request, Response, NextFunction } from 'express';

export interface RequestWithTrackForLogging extends Request {
  trackForLogging?: boolean;
}

export const trackForLogging = (
  req: RequestWithTrackForLogging,
  res: Response,
  next: NextFunction,
) => {
  req.trackForLogging = true;
  next();
};

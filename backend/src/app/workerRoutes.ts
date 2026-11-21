// Worker actions on customer-app jobs (parity spec H8, H9, H11), for the
// worker's own jobs only. Mounted at /api/app-worker; ShineStaff worker login.
//
// Workers can't reject or cancel app jobs. Instead:
// - On the way: the customer sees "Expert on the way".
// - Customer not available: needs a photo at the address (with GPS when the
//   phone gives it); first time free, then the late fee (H9).
// - Car is a different size: the customer must accept the new bill in the
//   app before work starts; if the longer job doesn't fit the day, nothing
//   changes and the office is alerted (H11).

import { NextFunction, Request, Response, Router } from 'express';
import Job from '../models/Job';
import User from '../models/User';
import { authenticateJWT, authorizeRoles, AuthRequest } from '../middleware/auth';
import { saveLocally, uploadToCloudinary } from '../config/cloudinary';
import { isValidIndiaCoord } from '../services/googleMapsService';
import { AdminError } from './errors';
import { CAR_TYPES, CarType } from './models/catalog';
import { alertAdmins } from './notify';
import * as admin from './services/admin';

const ownAppJob = async (req: AuthRequest) => {
  const j = await Job.findById(req.params.id).catch(() => null);
  if (!j || j.source !== 'app' || !j.app) throw new AdminError('This is not an app booking');
  if (String(j.workerId ?? '') !== req.user!.id) throw new AdminError('This job is not assigned to you');
  return j;
};

const workerName = async (req: AuthRequest) => {
  const u = await User.findById(req.user!.id).select('name').lean();
  return `Worker (${u?.name ?? 'Worker'})`;
};

const run =
  (fn: (req: AuthRequest) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req as AuthRequest)
      .then((body) => res.json(body))
      .catch(next);
  };

export const appWorkerRouter = (): Router => {
  const r = Router();
  r.use(authenticateJWT as never, authorizeRoles('worker') as never);

  r.post(
    '/jobs/:id/on-the-way',
    run(async (req) => {
      const j = await ownAppJob(req);
      await admin.onTheWay(j.app!.ref, await workerName(req));
      return { job: await Job.findById(j._id).lean() };
    })
  );

  r.post(
    '/jobs/:id/customer-not-available',
    run(async (req) => {
      const j = await ownAppJob(req);
      const photo = req.body?.photoDataUrl;
      if (typeof photo !== 'string' || photo.length < 100) {
        throw new AdminError('Take a photo at the address first');
      }
      let url = '';
      try {
        url = await uploadToCloudinary(photo, 'job_missed_photos');
      } catch {
        url = saveLocally(photo, 'job_missed_photos');
      }
      const loc = req.body?.location;
      await Job.updateOne(
        { _id: j._id },
        {
          $push: { attachments: url },
          ...(loc && isValidIndiaCoord(loc.lat, loc.lng)
            ? { $set: { beforePhotoGPS: { lat: Number(loc.lat), lng: Number(loc.lng) }, beforePhotoTime: new Date() } }
            : {}),
        }
      );
      await admin.missed(j.app!.ref, await workerName(req));
      alertAdmins({ type: 'APP_CUSTOMER_REQUEST', ref: j.app!.ref, message: `Customer not available for ${j.app!.ref}` });
      return { job: await Job.findById(j._id).lean() };
    })
  );

  r.post(
    '/jobs/:id/car-size',
    run(async (req) => {
      const j = await ownAppJob(req);
      const to = req.body?.to as CarType;
      if (!CAR_TYPES.includes(to)) throw new AdminError('Pick the car size');
      if (to === j.app!.carType) throw new AdminError('That is the size already booked');
      const view = await admin.carSize(j.app!.ref, to, await workerName(req));
      if (!view) {
        alertAdmins({
          type: 'APP_CUSTOMER_REQUEST',
          ref: j.app!.ref,
          message: `${j.app!.ref}: car is a ${to}, the longer job doesn't fit. Please call the worker.`,
        });
        throw new AdminError("The bigger car doesn't fit before your next job. The office has been told; please call them.");
      }
      return {
        job: await Job.findById(j._id).lean(),
        newTotal: view.pendingChange?.newBill?.total,
        message: 'The customer must accept the new price in the app. Start after they accept.',
      };
    })
  );

  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AdminError) {
      res.status(409).json({ message: err.message });
      return;
    }
    console.error('[app worker]', err);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  });
  return r;
};

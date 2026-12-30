import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import RefreshToken from '../models/RefreshToken';
import { MIN_PASSWORD_LENGTH, staffPhoneToSave } from '../utils/phone';
import Attendance from '../models/Attendance';
import Job from '../models/Job';
import Overtime from '../models/Overtime';
import TravelLog from '../models/TravelLog';
import SalaryRequest from '../models/SalaryRequest';
import Leave from '../models/Leave';
import { uploadToCloudinary } from '../config/cloudinary';
import { AuthRequest } from '../middleware/auth';
import { logAudit } from '../utils/auditLog';
import Settings from '../models/Settings';
import { resolveLocationInput, isValidIndiaCoord } from '../services/googleMapsService';
import { getIO } from '../index';

/** Skills a worker can have. 'detailing': the customer app gives detailing
 *  bookings only to these workers. */
const KNOWN_SKILLS = ['detailing'];

/** The known skills in [v] (a list from the form), or undefined when not sent. */
const cleanSkills = (v: unknown): string[] | undefined => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && KNOWN_SKILLS.includes(x)))];
};

export const getWorkers = async (req: Request, res: Response) => {
  try {
    const { company, status, includeLeft } = req.query;
    const filter: any = { role: 'worker' };
    // Workers who left are only listed when asked for (Worker Management).
    if (includeLeft !== 'true') filter.leftAt = null;

    if (company && company !== 'All') {
      filter.company = { $in: [company, 'Both'] };
    }
    if (status === 'active') {
      filter.status = { $ne: 'inactive' };
    } else if (status) {
      filter.status = status;
    }

    const workers = await User.find(filter).select('-password').lean();
    res.status(200).json(workers);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const getWorkerDetails = async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const worker = await User.findById(id).select('-password');
    if (!worker || worker.role !== 'worker') {
      return res.status(404).json({ message: 'Worker not found' });
    }

    // Parallelize all queries for extreme performance optimization (loads in milliseconds!)
    const [
      attendance,
      jobs,
      overtimes,
      travelLogs,
      payouts,
      totalJobs,
      completedJobs,
      presentDays
    ] = await Promise.all([
      Attendance.find({ workerId: id }).sort({ checkInTime: -1 }).limit(30),
      Job.find({ workerId: id }).sort({ createdAt: -1 }).limit(30),
      Overtime.find({ workerId: id }).sort({ date: -1 }).limit(30),
      TravelLog.find({ workerId: id }).populate('jobId').sort({ date: -1 }).limit(30),
      SalaryRequest.find({ workerId: id }).sort({ createdAt: -1 }).limit(30),
      Job.countDocuments({ workerId: id }),
      Job.countDocuments({ workerId: id, status: 'completed' }),
      Attendance.countDocuments({
        workerId: id,
        status: { $in: ['present', 'late', 'half-day'] }
      })
    ]);

    const totalDays = 30; // standard last 30 days
    const completionRate = totalJobs > 0 ? Math.round((completedJobs / totalJobs) * 100) : 100;
    const attendanceRate = Math.round((presentDays / totalDays) * 100);

    // Score out of 100
    const performanceScore = Math.min(100, Math.round((completionRate * 0.6) + (attendanceRate * 0.4)));

    res.status(200).json({
      worker,
      attendance,
      jobs,
      overtimes,
      travelLogs,
      payouts,
      stats: {
        totalJobs,
        completedJobs,
        completionRate,
        attendanceRate,
        performanceScore
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const addWorker = async (req: Request, res: Response) => {
    const {
      name,
      email,
      password,
      phone,
      address,
      homeLocation,
      aadhaarNumber,
      dailySalary,
      monthlySalary,
      company,
      weeklyHoliday,
      skills,
      photoDataUrl
    } = req.body;

    try {
      const checked = await staffPhoneToSave(phone);
      if ('error' in checked) return res.status(checked.status).json({ message: checked.error });
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
      }
      const targetEmail = email || `${checked.phone}@shinestaff.com`;
      const existing = await User.findOne({ email: targetEmail });
      if (existing) {
        return res.status(400).json({ message: 'Email already in use' });
      }

      let photoUrl = '';
      if (photoDataUrl) {
        photoUrl = await uploadToCloudinary(photoDataUrl, 'worker_photos');
      }

      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      // Auto-resolve Worker Home Location GPS
      const settings = await Settings.findOne({ settingsId: 'global' });
      let finalHome = homeLocation || { address: address || '', lat: undefined, lng: undefined };
      if (finalHome.address && !isValidIndiaCoord(finalHome.lat, finalHome.lng)) {
        const resolved = await resolveLocationInput(finalHome.address, settings?.googleMapsApiKey);
        if (resolved && isValidIndiaCoord(resolved.lat, resolved.lng)) {
          finalHome.lat = resolved.lat;
          finalHome.lng = resolved.lng;
        }
      }

      const worker = new User({
        name,
        email: targetEmail,
        password: hashedPassword,
        role: 'worker',
        company,
        phone: checked.phone,
        address,
        homeLocation: {
          address: finalHome.address || address || '',
          lat: isValidIndiaCoord(finalHome.lat, finalHome.lng) ? finalHome.lat : undefined,
          lng: isValidIndiaCoord(finalHome.lat, finalHome.lng) ? finalHome.lng : undefined
        },
        aadhaarNumber,
        dailySalary: Number(dailySalary) || Number((Number(monthlySalary || 0) / 30).toFixed(2)),
        monthlySalary: Number(monthlySalary) || Number((Number(dailySalary || 0) * 30).toFixed(2)),
        weeklyHoliday: weeklyHoliday || 'None',
        skills: cleanSkills(skills) ?? [],
        photo: photoUrl,
        status: 'active',
        joiningDate: new Date()
      });

      await worker.save();
      
      // Exclude password in response
      const workerObj = worker.toObject();
      delete workerObj.password;

      res.status(201).json({ message: 'Worker created successfully', worker: workerObj });
    } catch (error: any) {
      res.status(500).json({ message: 'Server error', error: error.message });
    }
  };

  export const editWorker = async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const {
      name,
      email,
      phone,
      address,
      homeLocation,
      aadhaarNumber,
      dailySalary,
      monthlySalary,
      company,
      weeklyHoliday,
      status,
      skills,
      photoDataUrl,
      newPassword
    } = req.body;

    try {
      const worker = await User.findById(id);
      if (!worker || worker.role !== 'worker') {
        return res.status(404).json({ message: 'Worker not found' });
      }

      // Mobile number (the worker logs in with it): valid and not someone else's.
      let newPhone: string | null = null;
      if (phone && phone !== worker.phone) {
        const checked = await staffPhoneToSave(phone, worker._id.toString());
        if ('error' in checked) return res.status(checked.status).json({ message: checked.error });
        newPhone = checked.phone;
      }
      // New password set by the admin (blank: keep the current one).
      const resetPassword = typeof newPassword === 'string' && newPassword.length > 0;
      if (resetPassword && newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
      }

      if (photoDataUrl && !photoDataUrl.startsWith('http')) {
        worker.photo = await uploadToCloudinary(photoDataUrl, 'worker_photos');
      }

      worker.name = name || worker.name;
      worker.email = email || worker.email;
      if (newPhone) worker.phone = newPhone;
      if (resetPassword) worker.password = await bcrypt.hash(newPassword, await bcrypt.genSalt(10));
      worker.address = address !== undefined ? address : worker.address;
      if (weeklyHoliday !== undefined) {
        worker.weeklyHoliday = weeklyHoliday;
      }
      const newSkills = cleanSkills(skills);
      if (newSkills !== undefined) {
        worker.skills = newSkills;
      }
      if (homeLocation !== undefined) {
        const settings = await Settings.findOne({ settingsId: 'global' });
        let homeAddr = homeLocation.address !== undefined ? homeLocation.address : (worker.homeLocation?.address || worker.address || '');
        let homeLat = homeLocation.lat !== undefined ? Number(homeLocation.lat) : worker.homeLocation?.lat;
        let homeLng = homeLocation.lng !== undefined ? Number(homeLocation.lng) : worker.homeLocation?.lng;

        if (homeAddr && !isValidIndiaCoord(homeLat, homeLng)) {
          const resolved = await resolveLocationInput(homeAddr, settings?.googleMapsApiKey);
          if (resolved && isValidIndiaCoord(resolved.lat, resolved.lng)) {
            homeLat = resolved.lat;
            homeLng = resolved.lng;
          }
        }

        worker.homeLocation = {
          address: homeAddr,
          lat: isValidIndiaCoord(homeLat, homeLng) ? homeLat : undefined,
          lng: isValidIndiaCoord(homeLat, homeLng) ? homeLng : undefined
        };
      }
      worker.aadhaarNumber = aadhaarNumber !== undefined ? aadhaarNumber : worker.aadhaarNumber;
      let finalMonthly = monthlySalary !== undefined ? Number(monthlySalary) : worker.monthlySalary;
      let finalDaily = dailySalary !== undefined ? Number(dailySalary) : worker.dailySalary;

      if (monthlySalary !== undefined && Number(monthlySalary) !== worker.monthlySalary) {
        finalMonthly = Number(monthlySalary);
        finalDaily = Number((finalMonthly / 30).toFixed(2));
      } else if (dailySalary !== undefined && Number(dailySalary) !== worker.dailySalary) {
        finalDaily = Number(dailySalary);
        finalMonthly = Number((finalDaily * 30).toFixed(2));
      }

      worker.dailySalary = finalDaily;
      worker.monthlySalary = finalMonthly;
      worker.company = company || worker.company;
      worker.status = status || worker.status;
      if (worker.status === 'active') worker.leftAt = null; // came back

      await worker.save();
      // A new password ends the worker's sessions on every phone.
      if (resetPassword) await RefreshToken.deleteMany({ userId: worker._id });

    logAudit(req, {
      action: 'updated',
      entityType: 'Worker',
      entityId: worker._id.toString(),
      summary: `Edited worker profile for ${worker.name}`
    });
    if (resetPassword) {
      logAudit(req, {
        action: 'updated',
        entityType: 'Worker',
        entityId: worker._id.toString(),
        summary: `Password reset by admin for ${worker.name}`
      });
    }

    try {
      getIO()?.emit('adminNotification', {
        type: 'WORKER_STATUS_CHANGED',
        workerId: worker._id,
        status: worker.status,
        name: worker.name
      });
    } catch (socketErr) {
      console.error('Failed to emit worker update socket notification:', socketErr);
    }

    const { password: _hash, ...safeWorker } = worker.toObject();
    res.status(200).json({ message: 'Worker updated successfully', worker: safeWorker });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/** Bookings that still have to be done. */
const OPEN_JOB_STATUSES = ['pending', 'accepted', 'rescheduled', 'on_the_way', 'started'];

/**
 * The worker left the company: no login and no new bookings, but the account
 * stays, so old bookings, attendance and salary records keep the name.
 */
export const deleteWorker = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const worker = await User.findById(id);
    if (!worker || worker.role !== 'worker') {
      return res.status(404).json({ message: 'Worker not found' });
    }

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const open = await Job.find({ workerId: id, date: { $gte: today }, status: { $in: OPEN_JOB_STATUSES } })
      .select('date')
      .sort({ date: 1 })
      .lean();
    if (open.length > 0) {
      const dates = [...new Set(open.map((j) => String(j.date)))].slice(0, 5).join(', ');
      return res.status(409).json({
        message: `${worker.name} still has ${open.length} upcoming booking${open.length === 1 ? '' : 's'} (${dates}). Give them to another worker first.`
      });
    }

    await User.updateOne({ _id: id }, { $set: { status: 'inactive', leftAt: worker.leftAt || new Date(), pushSubscriptions: [] } });
    await RefreshToken.deleteMany({ userId: id });

    logAudit(req, {
      action: 'updated',
      entityType: 'Worker',
      entityId: id,
      summary: `Marked ${worker.name} as left the company`
    });

    try {
      getIO()?.emit('adminNotification', {
        type: 'WORKER_STATUS_CHANGED',
        workerId: id,
        status: 'deleted'
      });
    } catch (socketErr) {
      console.error('Failed to emit worker delete socket notification:', socketErr);
    }

    res.status(200).json({ message: 'Worker marked as left' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const updateWorkerLocation = async (req: Request, res: Response) => {
  const { id } = req.params;
  const { lat, lng } = req.body;

  try {
    const worker = await User.findById(id);
    if (!worker || worker.role !== 'worker') {
      return res.status(404).json({ message: 'Worker not found' });
    }

    worker.currentLocation = { lat: Number(lat), lng: Number(lng) };
    worker.lastActive = new Date();
    await worker.save();

    res.status(200).json({ message: 'Location updated successfully', location: worker.currentLocation });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

const calculateDistanceKM = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371; // Radius of the earth in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c; // Distance in km
  return Math.round(d * 100) / 100; // round to 2 decimals
};

const parseTimeToMinutes = (timeStr: string): number => {
  const cleanStr = timeStr.trim().toUpperCase();
  const match = cleanStr.match(/^(\d+):(\d+)\s*(AM|PM)$/);
  if (!match) return 0;
  
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3];
  
  if (ampm === 'PM' && hours < 12) hours += 12;
  if (ampm === 'AM' && hours === 12) hours = 0;
  
  return hours * 60 + minutes;
};

const parseSlotToMinutes = (slotStr: string) => {
  const parts = slotStr.split('-');
  if (parts.length < 2) return null;
  const start = parseTimeToMinutes(parts[0]);
  const end = parseTimeToMinutes(parts[1]);
  return { start, end };
};

const slotsOverlap = (slotA: string, slotB: string): boolean => {
  const rangeA = parseSlotToMinutes(slotA);
  const rangeB = parseSlotToMinutes(slotB);
  if (!rangeA || !rangeB) return false;
  // Strictly overlap check: A starts before B ends, and A ends after B starts
  return (rangeA.start < rangeB.end) && (rangeA.end > rangeB.start);
};

export const getWorkerRecommendations = async (req: Request, res: Response) => {
  const { date, startTime, endTime, lat, lng, company } = req.body;

  if (!date || !startTime || !endTime) {
    return res.status(400).json({ message: 'Date, startTime, and endTime are required.' });
  }

  try {
    const workerFilter: any = { role: 'worker', status: { $ne: 'inactive' } };
    if (company && company !== 'All') {
      workerFilter.company = { $in: [company, 'Both'] };
    }
    const targetDate = new Date(date);

    // Parallelize all queries for extreme performance optimization (loads in milliseconds!)
    const [workers, leaves, attendance, dayJobs] = await Promise.all([
      User.find(workerFilter).select('-password'),
      Leave.find({
        status: 'approved',
        startDate: { $lte: targetDate },
        endDate: { $gte: targetDate }
      }),
      Attendance.find({ date }),
      Job.find({
        date,
        status: { $nin: ['cancelled', 'postponed'] }
      })
    ]);

    const leaveWorkerIds = new Set(leaves.map(l => l.workerId.toString()));
    const checkedInWorkerIds = new Set(attendance.map(a => a.workerId.toString()));

    const isDateToday = date === new Date().toISOString().split('T')[0];

    const result = [];
    const busyWorkersList: any[] = [];

    for (const worker of workers) {
      const workerIdStr = worker._id.toString();
      
      // A. Leave & Holiday Status
      const isOnLeave = leaveWorkerIds.has(workerIdStr);

      // Check weekly off day
      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const targetDayOfWeek = dayNames[targetDate.getDay()];
      const isOnHoliday = Boolean(worker.weeklyHoliday && worker.weeklyHoliday !== 'None' && worker.weeklyHoliday.toLowerCase() === targetDayOfWeek.toLowerCase());

      // B. Workload check
      const workerJobs = dayJobs.filter(j => j.workerId && j.workerId.toString() === workerIdStr);
      const workload = workerJobs.length;

      // C. Offline check (checked in today or profile inactive)
      const hasCheckedIn = checkedInWorkerIds.has(workerIdStr);
      let isOffline = worker.status === 'inactive';
      if (isDateToday && !hasCheckedIn) {
        isOffline = true;
      }

      // D. Schedule Conflict check
      let hasConflict = false;
      let conflictDetails = '';
      let freeAfter = '';
      const reqSlot = `${startTime} - ${endTime}`;

      for (const job of workerJobs) {
        if (job.timeSlot) {
          const overlap = slotsOverlap(job.timeSlot, reqSlot);
          if (overlap) {
            hasConflict = true;
            conflictDetails = `Conflict: ${job.title} (${job.timeSlot})`;
            const slotParts = job.timeSlot.split('-');
            if (slotParts.length > 1) {
              freeAfter = slotParts[1].trim();
            }
          }
        }
      }

      // E. Proximity calculations
      let distance = null;
      let eta = null;
      if (lat && lng && worker.currentLocation && worker.currentLocation.lat && worker.currentLocation.lng) {
        distance = calculateDistanceKM(Number(lat), Number(lng), worker.currentLocation.lat, worker.currentLocation.lng);
        eta = Math.round(distance * 2.5); // Estimate 2.5 mins per KM in city traffic
      }

      // F. Status calculation
      let status: 'Available' | 'Busy' | 'On Leave' | 'Holiday' | 'Offline' = 'Available';
      if (isOnHoliday) {
        status = 'Holiday';
      } else if (isOnLeave) {
        status = 'On Leave';
      } else if (hasConflict) {
        status = 'Busy';
      } else if (isOffline) {
        status = 'Offline';
      }

      // G. Match Score calculation
      let matchScore = 0;
      if (status === 'Available') {
        let score = 100;
        if (distance !== null) {
          score -= distance * 2; // Deduct 2% per KM
        }
        score -= workload * 5; // Deduct 5% per job already assigned today
        matchScore = Math.max(50, Math.round(score)); // Minimum 50% match if available
      }

      const workerInfo = {
        _id: worker._id,
        name: worker.name,
        photo: worker.photo || '',
        phone: worker.phone,
        company: worker.company,
        weeklyHoliday: worker.weeklyHoliday || 'None',
        isOnHoliday,
        status,
        distance,
        eta,
        workload,
        matchScore,
        conflictDetails,
        freeAfter
      };

      result.push(workerInfo);

      if (hasConflict && freeAfter) {
        busyWorkersList.push({
          name: worker.name,
          freeAfter
        });
      }
    }

    // Sort: Available workers by matchScore descending (and distance ascending), then Busy, then On Leave/Holiday/Offline
    result.sort((a, b) => {
      const statusOrder: { [key: string]: number } = { 'Available': 1, 'Busy': 2, 'On Leave': 3, 'Holiday': 4, 'Offline': 5 };
      const orderA = statusOrder[a.status] || 99;
      const orderB = statusOrder[b.status] || 99;
      if (orderA !== orderB) return orderA - orderB;
      if (a.status === 'Available') {
        return b.matchScore - a.matchScore;
      }
      return 0;
    });

    // Determine alternative suggestion if no available worker
    let alternativeSuggestion = '';
    const availableWorkers = result.filter(w => w.status === 'Available');
    if (availableWorkers.length === 0 && busyWorkersList.length > 0) {
      // Sort busy workers to find the one free earliest
      const sortedBusy = busyWorkersList.sort((a, b) => {
        const timeA = parseTimeToMinutes(a.freeAfter);
        const timeB = parseTimeToMinutes(b.freeAfter);
        return timeA - timeB;
      });
      if (sortedBusy.length > 0) {
        alternativeSuggestion = `${sortedBusy[0].name} will become free at ${sortedBusy[0].freeAfter}.`;
      }
    }

    res.status(200).json({
      recommendations: result,
      alternativeSuggestion
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

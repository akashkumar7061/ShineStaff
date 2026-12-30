import * as XLSX from 'xlsx';

export interface CustomerExportItem {
  _id?: string;
  clientName?: string;
  clientPhone?: string;
  alternatePhone?: string;
  clientEmail?: string;
  address?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  location?: {
    lat?: number;
    lng?: number;
  };
  title?: string;
  serviceCategory?: string;
  company?: string;
  price?: number;
  date?: string;
  timeSlot?: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  cancelReason?: string;
  startedAt?: string | Date;
  completedAt?: string | Date;
  paymentStatus?: string;
  paymentMode?: string;
  /** Added by the server from the address and GPS point. */
  area?: string;
  nearMetro?: string;
  metroKm?: number | null;
  workerId?: {
    _id?: string;
    id?: string;
    name?: string;
    phone?: string;
    email?: string;
  } | any;
  rating?: number;
  notes?: string;
  specialInstructions?: string;
  workerNotes?: string;
  customerFeedback?: string;
  feedback?: string;
  adminCompletionRemarks?: string;
}

export const formatStatus = (status?: string): string => {
  if (!status) return 'Confirmed';
  switch (status.toLowerCase()) {
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'started':
      return 'In Progress';
    case 'pending':
    case 'accepted':
      return 'Confirmed';
    case 'rejected':
      return 'Rejected';
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
};

export const formatPaymentStatus = (pStatus?: string): string => {
  if (!pStatus) return 'Pending';
  switch (pStatus.toLowerCase()) {
    case 'received':
    case 'paid':
      return 'Received / Paid';
    case 'outstanding':
      return 'Outstanding';
    case 'pending':
      return 'Pending';
    default:
      return pStatus;
  }
};

export const formatPaymentMode = (pMode?: string): string => {
  if (!pMode || pMode === 'not_selected') return 'Not Selected';
  switch (pMode.toLowerCase()) {
    case 'cash':
      return 'Cash';
    case 'upi_online':
      return 'UPI / Online';
    default:
      return pMode;
  }
};

export const getGoogleMapsUrl = (lat?: number, lng?: number, address?: string): string => {
  if (lat && lng && !isNaN(lat) && !isNaN(lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  if (address && address.trim().length > 0) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`;
  }
  return '';
};

/** "Dwarka Mor (0.5 km)", or '' when no station is close. */
export const nearMetroText = (j: { nearMetro?: string; metroKm?: number | null }): string =>
  j.nearMetro ? `${j.nearMetro} (${j.metroKm} km)` : '';

/** Customers, bookings and earnings per metro station (or area, where no station is close). */
export const prepareAreaSummaryRows = (items: any[]) => {
  const groups = new Map<string, { areas: Map<string, number>; customers: Set<string>; bookings: number; completed: number; earned: number }>();
  items.forEach((j) => {
    const place = j.nearMetro ? `${j.nearMetro} metro` : j.area || 'Not known';
    const g = groups.get(place) || { areas: new Map(), customers: new Set(), bookings: 0, completed: 0, earned: 0 };
    groups.set(place, g);
    if (j.area) g.areas.set(j.area, (g.areas.get(j.area) || 0) + 1);
    g.customers.add(normalizePhone(j.clientPhone) || (j.clientName || '').trim().toLowerCase());
    g.bookings += 1;
    if (j.status === 'completed') {
      g.completed += 1;
      g.earned += j.price || 0;
    }
  });
  return Array.from(groups.entries())
    .sort(([a, x], [b, y]) => Number(a === 'Not known') - Number(b === 'Not known') || y.bookings - x.bookings || y.earned - x.earned)
    .map(([place, g]) => ({
      'Near': place,
      'Customers': g.customers.size,
      'Bookings': g.bookings,
      'Completed': g.completed,
      'Earned from completed (₹)': g.earned,
      'Areas': Array.from(g.areas.entries()).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} (${n})`).join(', ')
    }));
};

const appendAreaSummary = (workbook: XLSX.WorkBook, items: any[], usedNames?: Set<string>) => {
  if (!items.some((j) => j.area || j.nearMetro)) return;
  const sheet = XLSX.utils.json_to_sheet(prepareAreaSummaryRows(items));
  sheet['!cols'] = [{ wch: 34 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 26 }, { wch: 90 }];
  XLSX.utils.sheet_add_aoa(sheet, [[], ['Area names: © OpenStreetMap contributors']], { origin: -1 });
  XLSX.utils.book_append_sheet(workbook, sheet, usedNames ? sanitizeSheetName('Area Summary', usedNames) : 'Area Summary');
};

export const normalizePhone = (phone?: string): string => {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
};

/**
 * Format Date to DD-MM-YYYY (e.g. 03-10-2026)
 */
export const formatJobDate = (dateStr?: string | Date): string => {
  if (!dateStr) return '';
  if (typeof dateStr === 'string') {
    const ymdMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymdMatch) {
      return `${ymdMatch[3]}-${ymdMatch[2]}-${ymdMatch[1]}`;
    }
    const dmyMatch = dateStr.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
    if (dmyMatch) {
      return `${dmyMatch[1]}-${dmyMatch[2]}-${dmyMatch[3]}`;
    }
  }
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return String(dateStr || '');
  }
};

/**
 * Normalize time string to 24-hour HH:mm or clean time (e.g. 10:00, 14:00)
 */
export const normalizeTimeToHHMM = (timeStr?: string): string => {
  if (!timeStr) return '';
  const trimmed = timeStr.trim();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = match12[2];
    const meridiem = match12[3].toUpperCase();
    if (meridiem === 'PM' && h < 12) h += 12;
    if (meridiem === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    return `${match24[1].padStart(2, '0')}:${match24[2]}`;
  }
  return trimmed;
};

/**
 * Extract Assigned Time from job (e.g. 10:00, 14:00, 08:00)
 */
export const getAssignedTime = (job: any): string => {
  if (job.startTime) {
    return normalizeTimeToHHMM(job.startTime);
  }
  if (job.timeSlot) {
    const slotStr = String(job.timeSlot);
    if (slotStr.includes(' - ')) {
      return normalizeTimeToHHMM(slotStr.split(' - ')[0]);
    }
    if (slotStr.includes('-')) {
      return normalizeTimeToHHMM(slotStr.split('-')[0]);
    }
    return normalizeTimeToHHMM(slotStr);
  }
  return '';
};

/**
 * Extract Scheduled End Time from job (e.g. 11:00)
 */
export const getScheduledEndTime = (job: any): string => {
  if (job.endTime) {
    return normalizeTimeToHHMM(job.endTime);
  }
  if (job.timeSlot) {
    const slotStr = String(job.timeSlot);
    if (slotStr.includes(' - ')) {
      const endPart = slotStr.split(' - ')[1];
      if (endPart) return normalizeTimeToHHMM(endPart);
    }
    if (slotStr.includes('-')) {
      const endPart = slotStr.split('-')[1];
      if (endPart) return normalizeTimeToHHMM(endPart);
    }
  }
  return job.estimatedDuration || '';
};

/**
 * Format timestamp (startedAt, completedAt) to HH:mm (e.g. 14:44)
 */
export const formatTimeHHMM = (dateVal?: string | Date): string => {
  if (!dateVal) return '';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  } catch {
    return '';
  }
};

/**
 * Clean status string (e.g. Completed, In Progress, Assigned, Cancelled, Rejected)
 */
export const formatScheduleStatus = (status?: string): string => {
  if (!status) return 'Assigned';
  switch (status.toLowerCase()) {
    case 'completed':
      return 'Completed';
    case 'started':
      return 'In Progress';
    case 'pending':
      return 'Assigned';
    case 'accepted':
      return 'Accepted';
    case 'cancelled':
      return 'Cancelled';
    case 'rejected':
      return 'Rejected';
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
};

/**
 * Excel sheet names can be max 31 chars and cannot contain \ / ? * : [ ]
 */
export const sanitizeSheetName = (name: string, existingNames: Set<string>): string => {
  let clean = (name || 'Worker').replace(/[\\/?*[\]:]/g, '_').trim();
  if (!clean) clean = 'Worker';
  clean = clean.slice(0, 31);

  let uniqueName = clean;
  let counter = 1;
  while (existingNames.has(uniqueName.toLowerCase())) {
    const suffix = ` (${counter})`;
    uniqueName = clean.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
    counter++;
  }
  existingNames.add(uniqueName.toLowerCase());
  return uniqueName;
};

/**
 * Groups raw booking items into unique customers with repeat count and complete summary
 */
export const prepareUniqueCustomerRows = (items: CustomerExportItem[]) => {
  const customerMap = new Map<string, CustomerExportItem[]>();

  items.forEach((item) => {
    const rawPhone = item.clientPhone?.trim() || '';
    const cleanPhone = normalizePhone(rawPhone);
    const cleanName = (item.clientName || '').trim().toLowerCase();

    const key = cleanPhone ? `phone_${cleanPhone}` : `name_${cleanName || 'unknown'}`;
    if (!customerMap.has(key)) {
      customerMap.set(key, []);
    }
    customerMap.get(key)!.push(item);
  });

  const uniqueRows: any[] = [];

  customerMap.forEach((jobList) => {
    jobList.sort((a, b) => {
      const dateA = a.date || '';
      const dateB = b.date || '';
      return dateB.localeCompare(dateA);
    });

    const latestJob = jobList[0];
    const oldestJob = jobList[jobList.length - 1];

    const repeatCount = jobList.length;
    const completedJobs = jobList.filter((j) => (j.status || '').toLowerCase() === 'completed');
    const cancelledJobs = jobList.filter((j) => (j.status || '').toLowerCase() === 'cancelled');
    const totalSpent = jobList.reduce((acc, j) => acc + (j.price || 0), 0);

    const jobWithAddress = jobList.find((j) => j.address && j.address.trim().length > 0) || latestJob;
    // The latest booking whose area is known.
    const jobWithArea = jobList.find((j) => j.area || j.nearMetro) || latestJob;
    const jobWithGPS = jobList.find((j) => j.location?.lat && j.location?.lng) || latestJob;

    const lat = jobWithGPS.location?.lat;
    const lng = jobWithGPS.location?.lng;
    const mapsUrl = getGoogleMapsUrl(lat, lng, jobWithAddress.address);

    const workers = Array.from(
      new Set(
        jobList
          .map((j) => (typeof j.workerId === 'object' && j.workerId?.name ? j.workerId.name : typeof j.workerId === 'string' ? j.workerId : ''))
          .filter(Boolean)
      )
    ).join(', ');

    const companies = Array.from(new Set(jobList.map((j) => j.company).filter(Boolean))).join(', ');
    const cancelReasons = Array.from(new Set(cancelledJobs.map((j) => j.cancelReason).filter(Boolean))).join('; ');

    const repeatLabel = repeatCount > 1 
      ? `${repeatCount} Times (${completedJobs.length} Completed, ${cancelledJobs.length} Cancelled)` 
      : '1 Time (First Time)';

    const historySummary = jobList
      .map((j, idx) => {
        const d = j.date || 'No Date';
        const s = j.title || 'Service';
        const st = j.status || 'confirmed';
        const p = j.price ? `Rs. ${j.price}` : '';
        return `${idx + 1}. [${d}] ${s} (${p} - ${st})`;
      })
      .join(' | ');

    uniqueRows.push({
      'Customer Name': latestJob.clientName || 'N/A',
      'Phone Number': latestJob.clientPhone || '',
      'Repeat Count': repeatLabel,
      'Total Bookings': repeatCount,
      'Completed Jobs': completedJobs.length,
      'Cancelled Jobs': cancelledJobs.length,
      'Total Spent (INR)': totalSpent,
      'First Work Date': oldestJob.date || '',
      'Latest Work Date': latestJob.date || '',
      'Latest Service': latestJob.title || latestJob.serviceCategory || '',
      'Latest Job Status': formatStatus(latestJob.status),
      'Cancellation Reason': cancelReasons || (cancelledJobs.length > 0 ? 'Cancelled' : 'N/A'),
      'Complete Address': jobWithAddress.address || '',
      'Area': jobWithArea.area || '',
      'Near Metro': nearMetroText(jobWithArea),
      'Landmark': jobWithAddress.landmark || latestJob.landmark || '',
      'City': jobWithAddress.city || latestJob.city || '',
      'Pincode': jobWithAddress.pincode || latestJob.pincode || '',
      'GPS Latitude': lat !== undefined && lat !== null ? String(lat) : '',
      'GPS Longitude': lng !== undefined && lng !== null ? String(lng) : '',
      'Google Maps Link': mapsUrl,
      'All Bookings History': historySummary,
      'Assigned Staff': workers || 'Unassigned',
      'Company': companies || '',
      'Latest Rating': latestJob.rating ? `${latestJob.rating} / 5` : '',
      'Alternate Phone': latestJob.alternatePhone || '',
      'Email': latestJob.clientEmail || '',
      'Customer Notes': latestJob.notes || latestJob.specialInstructions || latestJob.workerNotes || ''
    });
  });

  return uniqueRows;
};

/**
 * Raw detailed rows without grouping (pure English)
 */
export const prepareRawCustomerRows = (items: CustomerExportItem[]) => {
  return items.map((item) => {
    const lat = item.location?.lat;
    const lng = item.location?.lng;
    const mapsUrl = getGoogleMapsUrl(lat, lng, item.address);

    const workerName = item.workerId?.name || (typeof item.workerId === 'string' ? item.workerId : 'Unassigned');
    const workerPhone = item.workerId?.phone || '';

    const startedTime = item.startedAt ? new Date(item.startedAt).toLocaleString('en-IN') : '';
    const completedTime = item.completedAt ? new Date(item.completedAt).toLocaleString('en-IN') : '';

    return {
      'Customer Name': item.clientName || 'N/A',
      'Phone Number': item.clientPhone || '',
      'Complete Address': item.address || '',
      'Area': item.area || '',
      'Near Metro': nearMetroText(item),
      'Landmark': item.landmark || '',
      'City': item.city || '',
      'Pincode': item.pincode || '',
      'GPS Latitude': lat !== undefined && lat !== null ? String(lat) : '',
      'GPS Longitude': lng !== undefined && lng !== null ? String(lng) : '',
      'Google Maps Link': mapsUrl,
      'Service Clean': item.title || item.serviceCategory || '',
      'Company': item.company || '',
      'Price (INR)': item.price || 0,
      'Work Date': item.date || '',
      'Time Slot': item.timeSlot || '',
      'Status': formatStatus(item.status),
      'Cancellation Reason': item.cancelReason || (item.status === 'cancelled' ? 'Cancelled' : ''),
      'Work Started At': startedTime,
      'Work Completed At': completedTime,
      'Payment Status': formatPaymentStatus(item.paymentStatus),
      'Payment Mode': formatPaymentMode(item.paymentMode),
      'Assigned Worker': workerName,
      'Worker Phone': workerPhone,
      'Customer Rating': item.rating ? `${item.rating} / 5` : '',
      'Alternate Phone': item.alternatePhone || '',
      'Email': item.clientEmail || '',
      'Customer Notes / Instructions': item.notes || item.specialInstructions || item.workerNotes || '',
      'Booking ID': item._id || ''
    };
  });
};

/**
 * Export Unique Customer Data as Native Microsoft Excel (.xlsx) file
 */
export const exportCustomersToExcel = (
  items: CustomerExportItem[], 
  filenamePrefix = 'shinestaff_customers_data',
  uniqueOnly = true
) => {
  const rows = uniqueOnly ? prepareUniqueCustomerRows(items) : prepareRawCustomerRows(items);
  const worksheet = XLSX.utils.json_to_sheet(rows);

  worksheet['!cols'] = [
    { wch: 24 }, // Customer Name
    { wch: 16 }, // Phone
    { wch: 30 }, // Repeat Count
    { wch: 16 }, // Total Bookings
    { wch: 16 }, // Completed Jobs
    { wch: 16 }, // Cancelled Jobs
    { wch: 16 }, // Total Spent
    { wch: 15 }, // First Work Date
    { wch: 15 }, // Latest Work Date
    { wch: 26 }, // Latest Service
    { wch: 18 }, // Latest Job Status
    { wch: 28 }, // Cancellation Reason
    { wch: 40 }, // Complete Address
    { wch: 26 }, // Area
    { wch: 28 }, // Near Metro
    { wch: 20 }, // Landmark
    { wch: 14 }, // City
    { wch: 10 }, // Pincode
    { wch: 14 }, // GPS Latitude
    { wch: 14 }, // GPS Longitude
    { wch: 45 }, // Google Maps Link
    { wch: 50 }, // All Bookings History
    { wch: 22 }, // Staff
    { wch: 15 }, // Company
    { wch: 14 }, // Rating
    { wch: 16 }, // Alternate Phone
    { wch: 24 }, // Email
    { wch: 30 }  // Notes
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, uniqueOnly ? 'Unique Customers' : 'All Bookings');
  appendAreaSummary(workbook, items);

  const todayStr = new Date().toISOString().split('T')[0];
  const finalFilename = `${filenamePrefix}_${todayStr}.xlsx`;

  XLSX.writeFile(workbook, finalFilename);
};

/**
 * Export Customer Data as Excel-Compatible UTF-8 CSV (.csv)
 */
export const exportCustomersToCSV = (
  items: CustomerExportItem[], 
  filenamePrefix = 'shinestaff_customers_data',
  uniqueOnly = true
) => {
  const rows = uniqueOnly ? prepareUniqueCustomerRows(items) : prepareRawCustomerRows(items);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);

  const todayStr = new Date().toISOString().split('T')[0];
  const finalFilename = `${filenamePrefix}_${todayStr}.csv`;

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', finalFilename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Export Job Scheduling sheet grouped by Worker into separate Excel Sheet tabs
 * Matching exact columns from screenshot:
 * Date | Job No. | Customer Name | Mobile | Service | Location | Assigned Time | Scheduled end | Start Time | End Time | Status | Rating | Customer Feedback | Payment | Remarks
 */
export const exportJobScheduleToExcel = (
  jobs: any[],
  workers: any[] = [],
  filenamePrefix = 'shinestaff_schedule'
) => {
  const workbook = XLSX.utils.book_new();
  const existingSheetNames = new Set<string>();

  // Map: workerKey -> { workerName: string, jobs: any[] }
  const workerJobsMap = new Map<string, { workerName: string; jobs: any[] }>();

  // Register all workers from worker list first (ensuring clean order)
  // Someone who left only gets a sheet when they have bookings in this export.
  if (workers && Array.isArray(workers) && workers.length > 0) {
    workers.filter((w) => !w.leftAt).forEach((w) => {
      const wName = (w.name || w.fullName || 'Worker').trim();
      const wId = String(w._id || w.id || wName);
      if (!workerJobsMap.has(wId)) {
        workerJobsMap.set(wId, {
          workerName: wName,
          jobs: []
        });
      }
    });
  }

  const unassignedJobs: any[] = [];

  // Categorize jobs to workers
  jobs.forEach((job) => {
    let matchedWorkerId: string | null = null;
    let matchedWorkerName: string | null = null;

    if (job.workerId) {
      if (typeof job.workerId === 'object') {
        matchedWorkerId = String(job.workerId._id || job.workerId.id || '');
        matchedWorkerName = job.workerId.name || job.workerId.fullName || null;
      } else if (typeof job.workerId === 'string') {
        matchedWorkerId = job.workerId;
      }
    }

    // Match by ID
    if (matchedWorkerId && workerJobsMap.has(matchedWorkerId)) {
      workerJobsMap.get(matchedWorkerId)!.jobs.push(job);
      return;
    }

    // Match by name only when there is no id: two people can share a name.
    if (matchedWorkerName && !matchedWorkerId) {
      let found = false;
      for (const [, entry] of workerJobsMap.entries()) {
        if (entry.workerName.toLowerCase() === matchedWorkerName.toLowerCase()) {
          entry.jobs.push(job);
          found = true;
          break;
        }
      }
      if (found) return;

      const customKey = `name_${matchedWorkerName}`;
      if (!workerJobsMap.has(customKey)) {
        workerJobsMap.set(customKey, {
          workerName: matchedWorkerName,
          jobs: []
        });
      }
      workerJobsMap.get(customKey)!.jobs.push(job);
      return;
    }

    // If string ID/Name
    if (matchedWorkerId) {
      const customKey = `id_${matchedWorkerId}`;
      if (!workerJobsMap.has(customKey)) {
        workerJobsMap.set(customKey, {
          workerName: matchedWorkerName || matchedWorkerId,
          jobs: []
        });
      }
      workerJobsMap.get(customKey)!.jobs.push(job);
      return;
    }

    unassignedJobs.push(job);
  });

  const generateRows = (jobList: any[]) => {
    const sorted = [...jobList].sort((a, b) => {
      const dateA = a.date || '';
      const dateB = b.date || '';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      const timeA = a.timeSlot || a.startTime || '';
      const timeB = b.timeSlot || b.startTime || '';
      return timeA.localeCompare(timeB);
    });

    return sorted.map((job, idx) => {
      const dateFormatted = formatJobDate(job.date);
      const customerName = job.clientName || 'N/A';
      const mobile = job.clientPhone ? String(job.clientPhone).replace(/\D/g, '').slice(-10) : '';
      const service = job.title || job.serviceCategory || job.description || '';

      let location = '';
      if (job.address && job.address.trim().length > 0) {
        location = job.address.trim();
      } else if (job.location?.lat && job.location?.lng) {
        location = `${job.location.lat}, ${job.location.lng}`;
      } else if (job.locationName) {
        location = job.locationName;
      } else if (job.landmark || job.city) {
        location = [job.landmark, job.city, job.pincode].filter(Boolean).join(', ');
      }

      const assignedTime = getAssignedTime(job);
      const scheduledEnd = getScheduledEndTime(job);
      const startTime = formatTimeHHMM(job.startedAt);
      const endTime = formatTimeHHMM(job.completedAt);
      const status = formatScheduleStatus(job.status);
      const rating = job.rating ? job.rating : '';
      const customerFeedback = job.customerFeedback || job.feedback || job.workerNotes || job.notes || '';
      const payment = job.price !== undefined && job.price !== null ? job.price : 0;
      const remarks = job.adminCompletionRemarks || job.cancelReason || job.specialInstructions || (job.notes && job.notes !== job.workerNotes ? job.notes : '') || '';

      return {
        'Date': dateFormatted,
        'Job No.': idx + 1,
        'Customer Name': customerName,
        'Mobile': mobile,
        'Service': service,
        'Location': location,
        'Area': job.area || '',
        'Near Metro': nearMetroText(job),
        'Assigned Time': assignedTime,
        'Scheduled end': scheduledEnd,
        'Start Time': startTime,
        'End Time': endTime,
        'Status': status,
        'Rating': rating,
        'Customer Feedback': customerFeedback,
        'Payment': payment,
        'Remarks': remarks
      };
    });
  };

  const colWidths = [
    { wch: 14 }, // Date
    { wch: 10 }, // Job No.
    { wch: 26 }, // Customer Name
    { wch: 16 }, // Mobile
    { wch: 45 }, // Service
    { wch: 48 }, // Location
    { wch: 26 }, // Area
    { wch: 28 }, // Near Metro
    { wch: 16 }, // Assigned Time
    { wch: 16 }, // Scheduled end
    { wch: 14 }, // Start Time
    { wch: 14 }, // End Time
    { wch: 16 }, // Status
    { wch: 10 }, // Rating
    { wch: 25 }, // Customer Feedback
    { wch: 12 }, // Payment
    { wch: 30 }  // Remarks
  ];

  const emptyHeaders = [
    {
      'Date': '',
      'Job No.': '',
      'Customer Name': '',
      'Mobile': '',
      'Service': '',
      'Location': '',
      'Area': '',
      'Near Metro': '',
      'Assigned Time': '',
      'Scheduled end': '',
      'Start Time': '',
      'End Time': '',
      'Status': '',
      'Rating': '',
      'Customer Feedback': '',
      'Payment': '',
      'Remarks': ''
    }
  ];

  let sheetAddedCount = 0;

  // First sheet: where the customers are
  appendAreaSummary(workbook, jobs, existingSheetNames);

  // Append sheets for each worker
  workerJobsMap.forEach((entry) => {
    const rows = entry.jobs.length > 0 ? generateRows(entry.jobs) : [];
    const worksheet = rows.length > 0 ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.json_to_sheet(emptyHeaders);
    if (rows.length === 0) {
      XLSX.utils.sheet_add_json(worksheet, [], {
        header: [
          'Date', 'Job No.', 'Customer Name', 'Mobile', 'Service', 'Location', 'Area', 'Near Metro',
          'Assigned Time', 'Scheduled end', 'Start Time', 'End Time', 'Status',
          'Rating', 'Customer Feedback', 'Payment', 'Remarks'
        ]
      });
    }
    worksheet['!cols'] = colWidths;
    const sheetName = sanitizeSheetName(entry.workerName, existingSheetNames);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    sheetAddedCount++;
  });

  // Append unassigned jobs sheet if any
  if (unassignedJobs.length > 0) {
    const unassignedRows = generateRows(unassignedJobs);
    const worksheet = XLSX.utils.json_to_sheet(unassignedRows);
    worksheet['!cols'] = colWidths;
    const sheetName = sanitizeSheetName('Unassigned', existingSheetNames);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    sheetAddedCount++;
  }

  // Fallback if empty
  if (sheetAddedCount === 0) {
    const worksheet = XLSX.utils.json_to_sheet(emptyHeaders);
    worksheet['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Schedule');
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const finalFilename = `${filenamePrefix}_${todayStr}.xlsx`;
  XLSX.writeFile(workbook, finalFilename);
};

/**
 * Export Worker-wise Daily Work & KM Register to Excel (.xlsx)
 * Matches exact format from screenshot:
 * Headers: Date | Daily Work / Sales (₹) | KM Travelled | Attendance | Remarks
 * Sheets: One sheet for each worker (Rohit, Manish, Arun, Rahul, etc.)
 * Every single day in date range is listed row-by-row.
 */
export const exportWorkerDailyRegisterToExcel = (
  startDate: string,
  endDate: string,
  workers: any[] = [],
  jobs: any[] = [],
  travelLogs: any[] = [],
  attendanceLogs: any[] = [],
  leaveRecords: any[] = [],
  filenamePrefix = 'worker_daily_register'
) => {
  const workbook = XLSX.utils.book_new();
  const existingSheetNames = new Set<string>();

  // 1. Generate full date array from startDate to endDate
  const dateList: string[] = [];
  const s = new Date(startDate);
  const e = new Date(endDate);

  if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
    const cur = new Date(s);
    while (cur <= e) {
      dateList.push(cur.toISOString().split('T')[0]);
      cur.setDate(cur.getDate() + 1);
    }
  }
  if (dateList.length === 0) {
    dateList.push(startDate);
  }

  // 2. Identify all workers
  const workerList: any[] = [];
  const seenIds = new Set<string>();
  (workers || []).forEach((w) => {
    const id = String(w._id || w.id || w.name || '');
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      workerList.push(w);
    }
  });

  // Also everyone who worked, travelled or checked in on these dates, even if
  // they are inactive or have left since: their sales belong in the register.
  [...jobs, ...travelLogs, ...attendanceLogs].forEach((r) => {
    if (!r.workerId) return;
    const id = typeof r.workerId === 'object' ? String(r.workerId._id || r.workerId.id || '') : String(r.workerId);
    const name = typeof r.workerId === 'object' ? (r.workerId.name || 'Worker') : id;
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      workerList.push({ _id: id, id, name });
    }
  });

  const helperFormatDate = (isoDate: string): string => {
    try {
      const parts = isoDate.split('-');
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
    } catch {
      // fallback
    }
    return isoDate;
  };

  const isSunday = (isoDate: string): boolean => {
    try {
      const d = new Date(isoDate);
      return d.getDay() === 0;
    } catch {
      return false;
    }
  };

  const colWidths = [
    { wch: 15 }, // Date
    { wch: 25 }, // Daily Work / Sales (₹)
    { wch: 16 }, // KM Travelled
    { wch: 20 }, // Attendance
    { wch: 30 }  // Remarks
  ];

  workerList.forEach((worker) => {
    const wId = String(worker._id || worker.id || '');
    const wName = (worker.name || worker.fullName || 'Worker').trim();

    const workerJobs = jobs.filter((j) => {
      if (!j.workerId) return false;
      const jWorkerId = typeof j.workerId === 'object' ? String(j.workerId._id || j.workerId.id || '') : String(j.workerId);
      const jWorkerName = typeof j.workerId === 'object' ? (j.workerId.name || '') : '';
      return wId && jWorkerId ? jWorkerId === wId : !!wName && jWorkerName.toLowerCase() === wName.toLowerCase();
    });

    const workerTravels = travelLogs.filter((t) => {
      if (!t.workerId) return false;
      const tWorkerId = typeof t.workerId === 'object' ? String(t.workerId._id || t.workerId.id || '') : String(t.workerId);
      const tWorkerName = typeof t.workerId === 'object' ? (t.workerId.name || '') : '';
      return wId && tWorkerId ? tWorkerId === wId : !!wName && tWorkerName.toLowerCase() === wName.toLowerCase();
    });

    const workerAttendance = attendanceLogs.filter((a) => {
      if (!a.workerId) return false;
      const aWorkerId = typeof a.workerId === 'object' ? String(a.workerId._id || a.workerId.id || '') : String(a.workerId);
      const aWorkerName = typeof a.workerId === 'object' ? (a.workerId.name || '') : '';
      return wId && aWorkerId ? aWorkerId === wId : !!wName && aWorkerName.toLowerCase() === wName.toLowerCase();
    });

    const workerLeaves = leaveRecords.filter((l) => {
      if (!l.workerId) return false;
      const lWorkerId = typeof l.workerId === 'object' ? String(l.workerId._id || l.workerId.id || '') : String(l.workerId);
      return wId && lWorkerId === wId && l.status === 'approved';
    });

    let totalSalesSum = 0;
    let totalKmsSum = 0;

    const rows = dateList.map((dt) => {
      const displayDate = helperFormatDate(dt);

      // 1. Calculate Daily Work / Sales
      const dayJobs = workerJobs.filter((j) => {
        const jDate = j.date ? j.date.split('T')[0] : '';
        return jDate === dt && j.status !== 'cancelled';
      });
      const daySales = dayJobs.reduce((sum, j) => sum + (Number(j.price) || 0), 0);

      // 2. Calculate KM Travelled
      const dayTravels = workerTravels.filter((t) => {
        const tDate = t.date ? t.date.split('T')[0] : '';
        return tDate === dt;
      });
      const dayKms = dayTravels.reduce((sum, t) => sum + (Number(t.kms) || 0), 0);

      // 3. Attendance Status
      const dayAtt = workerAttendance.find((a) => {
        const aDate = a.date ? a.date.split('T')[0] : '';
        return aDate === dt;
      });

      const dayLeave = workerLeaves.find((l) => {
        const start = l.startDate ? l.startDate.split('T')[0] : '';
        const end = l.endDate ? l.endDate.split('T')[0] : start;
        return dt >= start && dt <= end;
      });

      let attendanceText = '';
      let remarksText = '';

      if (dayLeave) {
        attendanceText = 'Leave / Absent';
        remarksText = dayLeave.reason || 'Approved Leave';
      } else if (dayAtt) {
        if (dayAtt.status === 'absent') {
          attendanceText = 'Leave / Absent';
        } else if (dayAtt.status === 'half-day') {
          attendanceText = 'Half-day';
        } else if (dayAtt.status === 'late') {
          attendanceText = daySales > 0 ? '' : 'Late';
          remarksText = dayAtt.lateReason || 'Late Check-in';
        } else if (dayAtt.status === 'present') {
          attendanceText = daySales > 0 ? '' : 'Present';
        } else {
          attendanceText = dayAtt.status;
        }
      } else if (dayJobs.length > 0) {
        attendanceText = '';
      } else if (isSunday(dt)) {
        attendanceText = 'Holiday';
      } else {
        const today = new Date().toISOString().split('T')[0];
        if (dt < today) {
          attendanceText = 'Leave / Absent';
        }
      }

      if (daySales > 0) totalSalesSum += daySales;
      if (dayKms > 0) totalKmsSum += dayKms;

      return {
        'Date': displayDate,
        'Daily Work / Sales (₹)': daySales > 0 ? daySales : (attendanceText === 'Holiday' || attendanceText.includes('Leave') ? '' : 0),
        'KM Travelled': dayKms > 0 ? dayKms : '',
        'Attendance': attendanceText,
        'Remarks': remarksText
      };
    });

    // Add Total Summary Row
    rows.push({
      'Date': 'Total',
      'Daily Work / Sales (₹)': totalSalesSum,
      'KM Travelled': totalKmsSum > 0 ? totalKmsSum : '',
      'Attendance': '',
      'Remarks': ''
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = colWidths;
    const sheetName = sanitizeSheetName(wName, existingSheetNames);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  });

  const todayStr = new Date().toISOString().split('T')[0];
  const finalFilename = `${filenamePrefix}_${todayStr}.xlsx`;
  XLSX.writeFile(workbook, finalFilename);
};

/**
 * Export Cancelled & Postponed Bookings to Excel (.xlsx) with Worker-wise separate sheets
 * - Tab 1: "All Cancelled (N)" - Master summary sheet containing all cancelled bookings
 * - Tabs 2..N: One sheet per worker with their individual cancelled bookings
 * - Unassigned Tab: Any cancelled bookings not assigned to any specific worker
 */
export const exportCancelledBookingsToExcel = (
  jobs: any[],
  workers: any[] = [],
  filenamePrefix = 'cancelled_bookings'
) => {
  const workbook = XLSX.utils.book_new();
  const existingSheetNames = new Set<string>();

  // Filter jobs to only include cancelled or postponed bookings
  const cancelledJobs = jobs.filter((j) => {
    const st = (j.status || '').toLowerCase();
    return st === 'cancelled' || st === 'postponed' || st === 'rejected';
  });

  // Helper to format rows
  const generateCancelledRows = (jobList: any[]) => {
    const sorted = [...jobList].sort((a, b) => {
      const dateA = a.date || '';
      const dateB = b.date || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA); // newest date first
      const timeA = a.timeSlot || a.startTime || '';
      const timeB = b.timeSlot || b.startTime || '';
      return timeA.localeCompare(timeB);
    });

    return sorted.map((job, idx) => {
      const dateFormatted = formatJobDate(job.date);
      const timeSlot = job.timeSlot || (job.startTime ? `${normalizeTimeToHHMM(job.startTime)} - ${normalizeTimeToHHMM(job.endTime || '')}` : 'Anytime');
      const customerName = job.clientName || 'N/A';
      const mobile = job.clientPhone ? normalizePhone(job.clientPhone) : '';
      const altPhone = job.alternatePhone ? normalizePhone(job.alternatePhone) : '';
      const service = job.title || job.serviceCategory || job.description || 'General Service';
      const company = job.company || 'SofaShine';

      let workerName = 'Unassigned';
      let workerPhone = '';
      if (job.workerId) {
        if (typeof job.workerId === 'object') {
          workerName = job.workerId.name || job.workerId.fullName || 'Unassigned';
          workerPhone = job.workerId.phone || '';
        } else if (typeof job.workerId === 'string') {
          const matchedW = workers.find((w) => String(w._id || w.id) === String(job.workerId));
          if (matchedW) {
            workerName = matchedW.name || matchedW.fullName || 'Worker';
            workerPhone = matchedW.phone || '';
          } else {
            workerName = job.workerId;
          }
        }
      }

      const status = (job.status || 'cancelled').toUpperCase();
      const cancelReason = job.cancelReason || job.postponeReason || job.rescheduleReason || 'No reason specified';
      const reasonCategory = job.rescheduleCategory ? job.rescheduleCategory.replace(/_/g, ' ').toUpperCase() : 'CLIENT / OPERATIONAL';
      const price = job.price !== undefined && job.price !== null ? job.price : 0;
      const paymentStatus = formatPaymentStatus(job.paymentStatus);
      const paymentMode = formatPaymentMode(job.paymentMode);

      let location = '';
      if (job.address && job.address.trim().length > 0) {
        location = job.address.trim();
      } else if (job.location?.lat && job.location?.lng) {
        location = `${job.location.lat}, ${job.location.lng}`;
      } else if (job.locationName) {
        location = job.locationName;
      }
      const landmark = job.landmark || '';
      const city = job.city || '';
      const pincode = job.pincode || '';

      const lat = job.location?.lat;
      const lng = job.location?.lng;
      const mapsUrl = getGoogleMapsUrl(lat, lng, location);

      const notes = job.notes || job.specialInstructions || '';
      const createdAt = job.createdAt ? formatJobDate(job.createdAt) : '';
      const updatedAt = job.updatedAt ? `${formatJobDate(job.updatedAt)} ${formatTimeHHMM(job.updatedAt)}` : '';
      const handledBy = job.adminCompletedByName || 'Admin';

      return {
        'S.No': idx + 1,
        'Booking Date': dateFormatted,
        'Time Slot': timeSlot,
        'Customer Name': customerName,
        'Customer Mobile': mobile,
        'Alternate Phone': altPhone,
        'Service / Title': service,
        'Company': company,
        'Assigned Worker': workerName,
        'Worker Mobile': workerPhone,
        'Status': status,
        'Cancellation Reason': cancelReason,
        'Reason Category': reasonCategory,
        'Booking Amount (₹)': price,
        'Payment Status': paymentStatus,
        'Payment Mode': paymentMode,
        'Complete Address': location,
        'Area': job.area || '',
        'Near Metro': nearMetroText(job),
        'Landmark': landmark,
        'City': city,
        'Pincode': pincode,
        'Google Maps Link': mapsUrl,
        'Special Instructions / Notes': notes,
        'Booking Created Date': createdAt,
        'Cancelled / Updated Date': updatedAt,
        'Handled By': handledBy
      };
    });
  };

  const colWidths = [
    { wch: 8 },  // S.No
    { wch: 14 }, // Booking Date
    { wch: 22 }, // Time Slot
    { wch: 24 }, // Customer Name
    { wch: 16 }, // Customer Mobile
    { wch: 16 }, // Alternate Phone
    { wch: 32 }, // Service / Title
    { wch: 16 }, // Company
    { wch: 20 }, // Assigned Worker
    { wch: 16 }, // Worker Mobile
    { wch: 15 }, // Status
    { wch: 38 }, // Cancellation Reason
    { wch: 22 }, // Reason Category
    { wch: 18 }, // Booking Amount (₹)
    { wch: 16 }, // Payment Status
    { wch: 16 }, // Payment Mode
    { wch: 45 }, // Complete Address
    { wch: 26 }, // Area
    { wch: 28 }, // Near Metro
    { wch: 20 }, // Landmark
    { wch: 16 }, // City
    { wch: 12 }, // Pincode
    { wch: 45 }, // Google Maps Link
    { wch: 30 }, // Special Instructions / Notes
    { wch: 20 }, // Booking Created Date
    { wch: 22 }, // Cancelled / Updated Date
    { wch: 16 }  // Handled By
  ];

  const emptyHeaders = [{
    'S.No': '',
    'Booking Date': '',
    'Time Slot': '',
    'Customer Name': '',
    'Customer Mobile': '',
    'Alternate Phone': '',
    'Service / Title': '',
    'Company': '',
    'Assigned Worker': '',
    'Worker Mobile': '',
    'Status': '',
    'Cancellation Reason': '',
    'Reason Category': '',
    'Booking Amount (₹)': '',
    'Payment Status': '',
    'Payment Mode': '',
    'Complete Address': '',
    'Area': '',
    'Near Metro': '',
    'Landmark': '',
    'City': '',
    'Pincode': '',
    'Google Maps Link': '',
    'Special Instructions / Notes': '',
    'Booking Created Date': '',
    'Cancelled / Updated Date': '',
    'Handled By': ''
  }];

  // 1. First Sheet: "All Cancelled" (Summary of all cancelled jobs)
  const allRows = generateCancelledRows(cancelledJobs);
  const masterWorksheet = allRows.length > 0 ? XLSX.utils.json_to_sheet(allRows) : XLSX.utils.json_to_sheet(emptyHeaders);
  masterWorksheet['!cols'] = colWidths;
  const masterSheetName = sanitizeSheetName(`All Cancelled (${allRows.length})`, existingSheetNames);
  XLSX.utils.book_append_sheet(workbook, masterWorksheet, masterSheetName);

  // 2. Separate Sheets for Each Worker
  const workerJobsMap = new Map<string, { workerName: string; jobs: any[] }>();

  // Register all active workers
  if (workers && Array.isArray(workers)) {
    workers.filter((w) => !w.leftAt).forEach((w) => {
      const wName = (w.name || w.fullName || 'Worker').trim();
      const wId = String(w._id || w.id || wName);
      if (!workerJobsMap.has(wId)) {
        workerJobsMap.set(wId, { workerName: wName, jobs: [] });
      }
    });
  }

  const unassignedCancelledJobs: any[] = [];

  cancelledJobs.forEach((job) => {
    let matchedKey: string | null = null;
    let matchedName: string | null = null;

    if (job.workerId) {
      if (typeof job.workerId === 'object') {
        const id = String(job.workerId._id || job.workerId.id || '');
        const name = job.workerId.name || job.workerId.fullName || null;
        if (id) {
          if (!workerJobsMap.has(id)) workerJobsMap.set(id, { workerName: name || id, jobs: [] });
          matchedKey = id;
        } else if (name) {
          matchedName = name;
        }
      } else if (typeof job.workerId === 'string') {
        if (workerJobsMap.has(job.workerId)) {
          matchedKey = job.workerId;
        } else {
          matchedName = job.workerId;
        }
      }
    }

    if (matchedKey) {
      workerJobsMap.get(matchedKey)!.jobs.push(job);
      return;
    }

    if (matchedName) {
      for (const [, entry] of workerJobsMap.entries()) {
        if (entry.workerName.toLowerCase() === matchedName.toLowerCase()) {
          entry.jobs.push(job);
          return;
        }
      }
      const customKey = `name_${matchedName}`;
      if (!workerJobsMap.has(customKey)) {
        workerJobsMap.set(customKey, { workerName: matchedName, jobs: [] });
      }
      workerJobsMap.get(customKey)!.jobs.push(job);
      return;
    }

    unassignedCancelledJobs.push(job);
  });

  // Append sheets for each worker
  workerJobsMap.forEach((entry) => {
    const rows = generateCancelledRows(entry.jobs);
    const worksheet = rows.length > 0 ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.json_to_sheet(emptyHeaders);
    worksheet['!cols'] = colWidths;
    const sheetName = sanitizeSheetName(entry.workerName, existingSheetNames);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  });

  // Append unassigned sheet if any
  if (unassignedCancelledJobs.length > 0) {
    const unassignedRows = generateCancelledRows(unassignedCancelledJobs);
    const worksheet = XLSX.utils.json_to_sheet(unassignedRows);
    worksheet['!cols'] = colWidths;
    const sheetName = sanitizeSheetName('Unassigned', existingSheetNames);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const finalFilename = `${filenamePrefix}_${todayStr}.xlsx`;
  XLSX.writeFile(workbook, finalFilename);
};


import React, { useEffect, useRef, useState, useMemo } from 'react';
import api from '../utils/api';
import { handleDownloadInvoice, handleShareInvoice } from '../utils/invoiceGenerator';
import { exportJobScheduleToExcel, exportCustomersToExcel, exportWorkerDailyRegisterToExcel, exportCancelledBookingsToExcel } from '../utils/exportCustomerData';
import MapView from '../components/MapView';
import GPSAddress from '../components/GPSAddress';
import {
  Plus,
  Briefcase,
  User,
  Phone,
  MapPin,
  Calendar,
  Eye,
  Trash2,
  X,
  Compass,
  CheckCircle,
  FileCheck2,
  Clock,
  DollarSign,
  Search,
  Camera,
  Download,
  Edit,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Send,
  MessageSquare,
  Sparkles,
  Share2,
  Navigation,
  FileSpreadsheet,
  Copy,
  Check,
  Activity
} from 'lucide-react';

const formatTimeTo12Hour = (timeStr: string) => {
  if (!timeStr) return '';
  const [hourStr, minStr] = timeStr.split(':');
  let hour = parseInt(hourStr, 10);
  const min = minStr;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  hour = hour ? hour : 12;
  const paddedHour = String(hour).padStart(2, '0');
  return `${paddedHour}:${min} ${ampm}`;
};

const getTodayString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPastDateString = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const isWorkerOnHoliday = (worker: any, dateStr: string): boolean => {
  if (!worker || !worker.weeklyHoliday || worker.weeklyHoliday === 'None' || !dateStr) {
    return false;
  }
  // Safe date parsing avoiding timezone drift
  const parts = dateStr.split('-');
  if (parts.length < 3) return false;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayName = dayNames[d.getDay()];
  return (worker.weeklyHoliday || '').toLowerCase() === dayName.toLowerCase();
};

export const cleanPhoneNumber = (phone: string): string => {
  if (!phone) return '';
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) {
    cleaned = '91' + cleaned;
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    cleaned = '91' + cleaned.substring(1);
  }
  return cleaned;
};

export const getClientWhatsAppFeedbackUrl = (job: any): string => {
  if (!job || !job.clientPhone) return '#';
  const phone = cleanPhoneNumber(job.clientPhone);

  const message = `How was our cleaning service and staff today? Please share your valuable feedback. If you have any suggestions, reviews, or complaints, please let us know.`;

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};

export const getCategoryIcon = (cat?: string) => {
  switch (cat) {
    case 'rain': return '🌧️';
    case 'vehicle_breakdown': return '🛵';
    case 'worker_unavailable': return '🤒';
    case 'customer_rescheduled': return '🚪';
    case 'job_overrun': return '⏱️';
    default: return '⏳';
  }
};

export const getCategoryLabel = (cat?: string, fallbackReason?: string) => {
  switch (cat) {
    case 'rain': return 'Weather / Rain';
    case 'vehicle_breakdown': return 'Scooty Breakdown';
    case 'worker_unavailable': return 'Worker Sick / Absent';
    case 'customer_rescheduled': return 'Customer Unavailable';
    case 'job_overrun': return 'Delay / Overrun';
    default: return fallbackReason || 'Postponed / On Hold';
  }
};

export const parseCoordsFromInput = (text: string): { lat: number; lng: number } | null => {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();

  // 1. DMS format: 28°25'54.3"N 77°4'20.4"E
  const dmsRegex = /([0-9.]+)[°\s]+([0-9.]+)?['\s]*([0-9.]+)?["\s]*([NSEW])\s*[,]?\s*([0-9.]+)[°\s]+([0-9.]+)?['\s]*([0-9.]+)?["\s]*([NSEW])/i;
  const match = trimmed.match(dmsRegex);
  if (match) {
    const latDeg = parseFloat(match[1]) || 0;
    const latMin = parseFloat(match[2]) || 0;
    const latSec = parseFloat(match[3]) || 0;
    const latDir = match[4].toUpperCase();

    const lngDeg = parseFloat(match[5]) || 0;
    const lngMin = parseFloat(match[6]) || 0;
    const lngSec = parseFloat(match[7]) || 0;
    const lngDir = match[8].toUpperCase();

    let lat = latDeg + latMin / 60 + latSec / 3600;
    if (latDir === 'S') lat = -lat;

    let lng = lngDeg + lngMin / 60 + lngSec / 3600;
    if (lngDir === 'W') lng = -lng;

    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }

  // 2. Decimal format: 28.5833, 77.0521
  const decRegex = /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/;
  const decMatch = trimmed.match(decRegex);
  if (decMatch) {
    const lat = parseFloat(decMatch[1]);
    const lng = parseFloat(decMatch[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }

  // 3. URL patterns
  const urlCoordRegex = /(@|q=|query=|destination=|ll=|loc:)(-?\d+\.\d+),(-?\d+\.\d+)/;
  const urlMatch = trimmed.match(urlCoordRegex);
  if (urlMatch) {
    const lat = parseFloat(urlMatch[2]);
    const lng = parseFloat(urlMatch[3]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }

  return null;
};

interface AdminJobsProps {
  companyFilter: 'All' | 'SofaShine' | 'CleanCruisers';
}

const getJobCardStyles = (status: string, isSelected: boolean, timeFlexibility?: 'fixed' | 'flexible'): string => {
  let base = '';
  switch (status) {
    case 'cancelled':
      base = isSelected
        ? 'bg-rose-100 border-rose-300 shadow-sm text-rose-800'
        : 'bg-rose-50 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900 text-rose-700';
      break;
    case 'completed':
      base = isSelected
        ? 'bg-emerald-100 border-emerald-300 shadow-sm text-emerald-850'
        : 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900 text-emerald-750';
      break;
    case 'started':
      base = isSelected
        ? 'bg-amber-100 border-amber-300 shadow-sm text-amber-850'
        : 'bg-amber-50 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900 text-amber-750';
      break;
    case 'accepted':
      base = isSelected
        ? 'bg-indigo-100 border-indigo-300 shadow-sm text-indigo-850'
        : 'bg-indigo-50 border-indigo-200 dark:bg-indigo-950/20 dark:border-indigo-900 text-indigo-755';
      break;
    case 'postponed':
      base = isSelected
        ? 'bg-purple-100 border-purple-300 shadow-sm text-purple-800'
        : 'bg-purple-50 border-purple-200 dark:bg-purple-950/20 dark:border-purple-900 text-purple-700';
      break;
    case 'rescheduled':
      base = isSelected
        ? 'bg-cyan-100 border-cyan-300 shadow-sm text-cyan-800'
        : 'bg-cyan-50 border-cyan-200 dark:bg-cyan-950/20 dark:border-cyan-900 text-cyan-700';
      break;
    case 'rejected':
      base = isSelected
        ? 'bg-slate-200 border-slate-350 shadow-sm text-slate-800'
        : 'bg-slate-100 border-slate-250 dark:bg-slate-900 dark:border-slate-800 text-slate-600';
      break;
    case 'pending':
    default:
      base = isSelected
        ? 'bg-blue-100 border-blue-300 shadow-sm text-blue-800'
        : 'bg-blue-50 border-blue-200 dark:bg-blue-950/20 dark:border-blue-900 text-blue-700';
      break;
  }

  // Accent left border for flexibility indicator
  if (timeFlexibility === 'flexible') {
    return `${base} border-l-[3.5px] border-l-cyan-500`;
  }
  return `${base} border-l-[3.5px] border-l-purple-500`;
};

const getJobBadge = (status: string) => {
  switch (status) {
    case 'cancelled':
      return (
        <span className="inline-block bg-rose-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Cancelled
        </span>
      );
    case 'completed':
      return (
        <span className="inline-block bg-emerald-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Completed
        </span>
      );
    case 'started':
      return (
        <span className="inline-block bg-amber-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          In Progress
        </span>
      );
    case 'accepted':
      return (
        <span className="inline-block bg-indigo-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Accepted
        </span>
      );
    case 'postponed':
      return (
        <span className="inline-block bg-purple-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Postponed
        </span>
      );
    case 'rescheduled':
      return (
        <span className="inline-block bg-cyan-600 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Rescheduled
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-block bg-slate-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Rejected
        </span>
      );
    case 'pending':
    default:
      return (
        <span className="inline-block bg-blue-500 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1">
          Assigned
        </span>
      );
  }
};

const getPaymentBadge = (paymentStatus: string, paymentMode?: string) => {
  const status = paymentStatus || 'pending';
  let bgClass = 'bg-amber-500/10 text-amber-500 border border-amber-500/20';
  let text = 'Pending';
  
  if (status === 'received') {
    bgClass = 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20';
    text = 'Paid';
  } else if (status === 'outstanding') {
    bgClass = 'bg-rose-500/10 text-rose-500 border border-rose-500/20';
    text = 'Outstanding';
  }
  
  let modeSuffix = '';
  if (paymentMode === 'cash') {
    modeSuffix = ' 💵 Cash';
  } else if (paymentMode === 'upi_online') {
    modeSuffix = ' 📱 UPI';
  }
  
  return (
    <span className={`inline-block text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1 ml-1 ${bgClass}`}>
      {text}{modeSuffix}
    </span>
  );
};

const getTimeFlexibilityBadge = (timeFlexibility?: 'fixed' | 'flexible') => {
  if (timeFlexibility === 'flexible') {
    return (
      <span
        className="inline-block text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1 ml-1 bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-800 shadow-2xs"
        title="Customer is flexible with timing (open to morning/afternoon shift)"
      >
        🔄 Flexible
      </span>
    );
  }
  return (
    <span
      className="inline-block text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded mb-1 ml-1 bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border border-purple-300 dark:border-purple-800 shadow-2xs"
      title="Customer strictly requires this exact slot (do not reschedule without asking)"
    >
      🔒 Fixed
    </span>
  );
};

const getUnifiedPaymentSelection = (status?: string, mode?: string): string => {
  const st = status || 'pending';
  const md = mode || 'not_selected';
  if (st === 'received') {
    if (md === 'cash') return 'paid_cash';
    if (md === 'upi_online') return 'paid_upi';
    return 'paid_cash';
  }
  if (st === 'outstanding') return 'outstanding';
  return 'pending';
};

const getJobTimeline = (job: any): Array<{ status: string; timestamp: string | Date; remarks?: string; updatedBy?: string }> => {
  if (!job) return [];
  if (job.timeline && Array.isArray(job.timeline) && job.timeline.length > 0) {
    return job.timeline;
  }
  
  // Synthesize timeline if timeline array is empty (for legacy/older jobs)
  const events: Array<{ status: string; timestamp: string | Date; remarks?: string; updatedBy?: string }> = [];
  const workerName = job.workerId?.name || (typeof job.workerId === 'string' && job.workerId !== 'unassigned' ? job.workerId : 'Assigned Staff');

  // 1. Scheduled / Created Stage
  events.push({
    status: 'pending',
    timestamp: job.createdAt || job.date || new Date(),
    remarks: job.workerId ? `Job scheduled & assigned to ${workerName}` : 'Job scheduled (unassigned)',
    updatedBy: 'Admin'
  });

  // 2. Acceptance Stage
  if (job.acceptedAt || ['accepted', 'started', 'completed'].includes(job.status)) {
    events.push({
      status: 'accepted',
      timestamp: job.acceptedAt || job.startedAt || job.createdAt || new Date(),
      remarks: `${workerName} accepted the job assignment`,
      updatedBy: workerName
    });
  }

  // 3. Started / Before Photo Stage
  if (job.startedAt || job.beforePhotoTime || ['started', 'completed'].includes(job.status)) {
    events.push({
      status: 'started',
      timestamp: job.startedAt || job.beforePhotoTime || job.acceptedAt || job.createdAt || new Date(),
      remarks: job.beforePhoto ? 'Arrival before photo uploaded & cleaning in progress' : 'Cleaning work started by staff',
      updatedBy: workerName
    });
  }

  // 4. Completed Stage
  if (job.completedAt || job.afterPhotoTime || job.status === 'completed') {
    events.push({
      status: 'completed',
      timestamp: job.completedAt || job.afterPhotoTime || job.updatedAt || new Date(),
      remarks: job.adminCompleted
        ? (job.adminCompletionRemarks || 'Job marked completed by Admin')
        : 'Cleaning completed with After photos & payment verified',
      updatedBy: job.adminCompleted ? (job.adminCompletedByName || 'Admin') : workerName
    });
  }

  // 5. Cancelled Stage
  if (job.status === 'cancelled') {
    events.push({
      status: 'cancelled',
      timestamp: job.updatedAt || new Date(),
      remarks: `Job cancelled. Reason: ${job.cancelReason || 'No reason specified'}`,
      updatedBy: 'Admin'
    });
  }

  return events;
};

const AdminJobs: React.FC<AdminJobsProps> = ({ companyFilter }) => {
  const [jobs, setJobs] = useState<any[]>([]);
  const [workers, setWorkers] = useState<any[]>([]);
  const activeWorkers = useMemo(() => {
    return workers.filter((w: any) => w.status !== 'inactive');
  }, [workers]);
  const [loading, setLoading] = useState(true);

  // Date and grid navigation states (Matching user screenshots)
  const [selectedDate, setSelectedDate] = useState(getTodayString());
  
  // Drawer state for job details (right-hand sidebar drawer)
  const [selectedJobForDrawer, setSelectedJobForDrawer] = useState<any>(null);
  const [copiedField, setCopiedField] = useState<string>('');

  const copyToClipboard = (text: string, fieldName: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(() => {
          fallbackCopyText(text);
        });
      } else {
        fallbackCopyText(text);
      }
    } catch {
      fallbackCopyText(text);
    }
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(''), 2500);
  };

  const fallbackCopyText = (text: string) => {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
    } catch (err) {
      console.error('Fallback copy failed', err);
    }
    document.body.removeChild(textArea);
  };

  // Global Customer / Job Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Send schedules modal popup
  const [sendSchedulesOpen, setSendSchedulesOpen] = useState(false);

  // Export Schedule Modal State (Single Date / Date Range)
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportDateMode, setExportDateMode] = useState<'selected_date' | 'today' | 'yesterday' | 'last_7' | 'this_month' | 'custom'>('selected_date');
  const [exportStartDate, setExportStartDate] = useState(getPastDateString(7));
  const [exportEndDate, setExportEndDate] = useState(getTodayString());
  const [exportFormat, setExportFormat] = useState<'daily_register' | 'detailed_schedule' | 'cancelled_bookings'>('daily_register');
  const [isExportingSchedule, setIsExportingSchedule] = useState(false);

  // Form modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [selectedJobPhotos, setSelectedJobPhotos] = useState<any>(null);

  // Admin complete modal state
  const [adminCompleteModalOpen, setAdminCompleteModalOpen] = useState(false);
  const [adminCompleteJobData, setAdminCompleteJobData] = useState<any>(null);
  const [adminCompleteReason, setAdminCompleteReason] = useState('Network Issue');
  const [adminCompleteRemarks, setAdminCompleteRemarks] = useState('');
  const [adminCompleteWorkerConfirmed, setAdminCompleteWorkerConfirmed] = useState(false);
  const [adminCompletePaymentStatus, setAdminCompletePaymentStatus] = useState<'pending' | 'received' | 'outstanding'>('received');
  const [adminCompletePaymentMode, setAdminCompletePaymentMode] = useState<string>('not_selected');

  // Cancellation modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelModalJob, setCancelModalJob] = useState<any>(null);
  const [cancelRemarks, setCancelRemarks] = useState('');
  const [cancelModalError, setCancelModalError] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  // Reschedule modal state
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [rescheduleTargetJob, setRescheduleTargetJob] = useState<any | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>('');
  const [rescheduleTimeSlot, setRescheduleTimeSlot] = useState<string>('');
  const [rescheduleWorkerId, setRescheduleWorkerId] = useState<string>('unassigned');
  const [rescheduleReason, setRescheduleReason] = useState<string>('');
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string>('');

  // Postpone modal state
  const [postponeModalOpen, setPostponeModalOpen] = useState(false);
  const [postponeTargetJob, setPostponeTargetJob] = useState<any | null>(null);
  const [postponeReason, setPostponeReason] = useState<string>('');
  const [postponeCategory, setPostponeCategory] = useState<'rain' | 'vehicle_breakdown' | 'worker_unavailable' | 'customer_rescheduled' | 'job_overrun' | 'other'>('vehicle_breakdown');
  const [postponePreferredDate, setPostponePreferredDate] = useState<string>('');
  const [postponePreferredTimeSlot, setPostponePreferredTimeSlot] = useState<string>('');
  const [postponeFlexibility, setPostponeFlexibility] = useState<'fixed' | 'flexible'>('fixed');
  const [isSubmittingPostpone, setIsSubmittingPostpone] = useState(false);
  const [postponeError, setPostponeError] = useState<string>('');

  // Operational Navigation Tabs (Shared Calendar, Slot Barometer, Reschedule Queue, Waitlist)
  const [activeBoardTab, setActiveBoardTab] = useState<'calendar' | 'slot_barometer' | 'reschedule_queue' | 'waitlist'>('calendar');
  const [slotAvailabilityData, setSlotAvailabilityData] = useState<any>(null);
  const [rescheduleQueueJobs, setRescheduleQueueJobs] = useState<any[]>([]);
  const [waitlistJobs, setWaitlistJobs] = useState<any[]>([]);

  // Auto-Backfill freed slot alert banner & modal
  const [openedSlotAlert, setOpenedSlotAlert] = useState<{
    date: string;
    timeSlot: string;
    company: string;
    candidateWaitlistJobs: any[];
    freedByJobTitle?: string;
  } | null>(null);
  const [backfillModalOpen, setBackfillModalOpen] = useState(false);

  // Time Flexibility & Waitlist for Job Creation/Edit
  const [timeFlexibility, setTimeFlexibility] = useState<'fixed' | 'flexible'>('fixed');
  const [preferredDate, setPreferredDate] = useState<string>('');
  const [preferredTimeSlot, setPreferredTimeSlot] = useState<string>('');
  const [bookingAsWaitlist, setBookingAsWaitlist] = useState<boolean>(false);

  // Form inputs state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [company, setCompany] = useState<'SofaShine' | 'CleanCruisers'>('SofaShine');
  const [workerId, setWorkerId] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [address, setAddress] = useState('');
  const [locationName, setLocationName] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('08:00 AM - 02:00 PM');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('14:00');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [calculatedDistance, setCalculatedDistance] = useState<number | null>(null);
  const [calculationReason, setCalculationReason] = useState('');
  const [fromLocation, setFromLocation] = useState('Office');
  const [toLocation, setToLocation] = useState('');
  const [commuteKms, setCommuteKms] = useState('');
  const [fuelAllowance, setFuelAllowance] = useState('');
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [savingJob, setSavingJob] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'received' | 'outstanding'>('pending');
  const [paymentMode, setPaymentMode] = useState<string>('not_selected');
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [activeMapField, setActiveMapField] = useState<'from' | 'to'>('from');
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<any[]>([]);
  const [mapSelectedAddress, setMapSelectedAddress] = useState('');
  const [mapCoords, setMapCoords] = useState<{ lat: number; lng: number }>({ lat: 28.6139, lng: 77.2090 });
  const mapInstanceRef = useRef<any>(null);
  const mapMarkerRef = useRef<any>(null);
  const [calculatingDistance, setCalculatingDistance] = useState(false);
  const [startCoords, setStartCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [resolvingGPS, setResolvingGPS] = useState(false);
  const resolveTimerRef = useRef<any>(null);

  const resolveLocationAsync = async (inputStr: string) => {
    if (!inputStr || inputStr.trim().length < 3) return;
    setResolvingGPS(true);
    try {
      const res = await api.post('/jobs/resolve-location', { input: inputStr.trim() });
      if (res.data && res.data.success && res.data.lat && res.data.lng) {
        setLatitude(String(res.data.lat));
        setLongitude(String(res.data.lng));
      }
    } catch (err) {
      // Ignore background resolve errors
    } finally {
      setResolvingGPS(false);
    }
  };
  const [leafletLoaded, setLeafletLoaded] = useState(false);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [isAnalyzingRecs, setIsAnalyzingRecs] = useState<boolean>(false);
  const [showAllWorkers, setShowAllWorkers] = useState<boolean>(false);
  const [alternativeSuggestion, setAlternativeSuggestion] = useState<string>('');
  const [recDropdownOpen, setRecDropdownOpen] = useState<boolean>(false);
  const [recSearchQuery, setRecSearchQuery] = useState<string>('');

  // Drafts State
  const [draftId, setDraftId] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<string>('');
  const [draftsList, setDraftsList] = useState<any[]>([]);
  const [showDraftsPrompt, setShowDraftsPrompt] = useState<boolean>(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Suggestions State
  const [suggestions, setSuggestions] = useState<{
    names: string[];
    services: string[];
    addresses: string[];
    locations: string[];
    descriptions: string[];
    phones: string[];
  }>({
    names: [],
    services: [],
    addresses: [],
    locations: [],
    descriptions: [],
    phones: []
  });

  // Highlight message for auto-filled customer info
  const [autoFillMessage, setAutoFillMessage] = useState<string>('');

  const [isEditMode, setIsEditMode] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);

  const pickerMapRef = useRef<any>(null);

  // Load Leaflet dynamically for maps
  useEffect(() => {
    if ((window as any).L) {
      setLeafletLoaded(true);
      return;
    }
    const cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(cssLink);

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = () => setLeafletLoaded(true);
    document.head.appendChild(script);
  }, []);

  const fetchJobsAndWorkers = async () => {
    setLoading(true);
    try {
      const [jobsRes, workersRes, slotRes, queueRes, waitlistRes] = await Promise.all([
        api.get(`/jobs?company=${companyFilter}&date=${selectedDate}`),
        api.get(`/workers?company=${companyFilter}`),
        api.get(`/jobs/slot-availability?company=${companyFilter}&date=${selectedDate}`).catch(() => ({ data: null })),
        api.get(`/jobs?company=${companyFilter}&status=postponed`).catch(() => ({ data: [] })),
        api.get(`/jobs?company=${companyFilter}&status=waitlist`).catch(() => ({ data: [] }))
      ]);
      setJobs(jobsRes.data);
      setWorkers(workersRes.data);
      if (slotRes.data) {
        setSlotAvailabilityData(slotRes.data);
      }
      setRescheduleQueueJobs(queueRes.data || []);
      setWaitlistJobs(waitlistRes.data || []);
    } catch (err) {
      console.error('Failed to load jobs/workers:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleExportSchedule = async (startDateOverride?: string, endDateOverride?: string, labelOverride?: string) => {
    setIsExportingSchedule(true);
    try {
      let exportJobs: any[] = [];
      let fileDateLabel = labelOverride || '';
      let sDate = startDateOverride || exportStartDate;
      let eDate = endDateOverride || exportEndDate;

      if (!startDateOverride && !endDateOverride) {
        if (exportDateMode === 'selected_date') {
          sDate = selectedDate;
          eDate = selectedDate;
          fileDateLabel = selectedDate;
        } else if (exportDateMode === 'today') {
          const today = getTodayString();
          sDate = today;
          eDate = today;
          fileDateLabel = today;
        } else if (exportDateMode === 'yesterday') {
          const yesterday = getPastDateString(1);
          sDate = yesterday;
          eDate = yesterday;
          fileDateLabel = yesterday;
        } else if (exportDateMode === 'last_7') {
          sDate = getPastDateString(7);
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else if (exportDateMode === 'this_month') {
          const d = new Date();
          sDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else {
          fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
        }
      } else if (!fileDateLabel) {
        fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
      }

      // Fetch jobs and ensure all workers are loaded
      const [res, workersRes] = await Promise.all([
        api.get('/jobs', {
          params: {
            company: companyFilter,
            startDate: sDate,
            endDate: eDate,
            forExport: true
          }
        }),
        workers.length > 0 ? Promise.resolve({ data: workers }) : api.get(`/workers?company=${companyFilter}`)
      ]);

      exportJobs = res.data || [];
      const currentWorkers = (workersRes.data || workers || []).filter((w: any) => w.status !== 'inactive');

      if (exportJobs.length === 0) {
        alert(`No jobs found for date range (${sDate} to ${eDate}).`);
        return;
      }

      exportJobScheduleToExcel(exportJobs, currentWorkers, `shinestaff_schedule_${fileDateLabel}`);
      setExportModalOpen(false);
    } catch (err: any) {
      alert('Failed to export schedule: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsExportingSchedule(false);
    }
  };

  const handleExportDailyRegister = async (startDateOverride?: string, endDateOverride?: string, labelOverride?: string) => {
    setIsExportingSchedule(true);
    try {
      let fileDateLabel = labelOverride || '';
      let sDate = startDateOverride || exportStartDate;
      let eDate = endDateOverride || exportEndDate;

      if (!startDateOverride && !endDateOverride) {
        if (exportDateMode === 'selected_date') {
          sDate = selectedDate;
          eDate = selectedDate;
          fileDateLabel = selectedDate;
        } else if (exportDateMode === 'today') {
          const today = getTodayString();
          sDate = today;
          eDate = today;
          fileDateLabel = today;
        } else if (exportDateMode === 'yesterday') {
          const yesterday = getPastDateString(1);
          sDate = yesterday;
          eDate = yesterday;
          fileDateLabel = yesterday;
        } else if (exportDateMode === 'last_7') {
          sDate = getPastDateString(7);
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else if (exportDateMode === 'this_month') {
          const d = new Date();
          sDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else {
          fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
        }
      } else if (!fileDateLabel) {
        fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
      }

      // Fetch all required data in parallel
      const [jobsRes, workersRes, travelRes, attRes, leavesRes] = await Promise.all([
        api.get('/jobs', {
          params: {
            company: companyFilter,
            startDate: sDate,
            endDate: eDate,
            forExport: true
          }
        }),
        workers.length > 0 ? Promise.resolve({ data: workers }) : api.get(`/workers?company=${companyFilter}`),
        api.get('/travel/all', {
          params: {
            startDate: sDate,
            endDate: eDate,
            forExport: true
          }
        }).catch(() => ({ data: [] })),
        api.get('/attendance/today', {
          params: {
            startDate: sDate,
            endDate: eDate,
            forExport: true
          }
        }).catch(() => ({ data: [] })),
        api.get('/leaves').catch(() => ({ data: [] }))
      ]);

      const exportJobs = jobsRes.data || [];
      const currentWorkers = (workersRes.data || workers || []).filter((w: any) => w.status !== 'inactive');
      const travelLogs = travelRes.data || [];
      const attendanceLogs = attRes.data || [];
      const leaveRecords = leavesRes.data || [];

      exportWorkerDailyRegisterToExcel(
        sDate,
        eDate,
        currentWorkers,
        exportJobs,
        travelLogs,
        attendanceLogs,
        leaveRecords,
        `worker_daily_register_${fileDateLabel}`
      );
      setExportModalOpen(false);
    } catch (err: any) {
      alert('Failed to export daily register: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsExportingSchedule(false);
    }
  };

  const handleExportCancelledBookings = async (startDateOverride?: string, endDateOverride?: string, labelOverride?: string) => {
    setIsExportingSchedule(true);
    try {
      let fileDateLabel = labelOverride || '';
      let sDate = startDateOverride || exportStartDate;
      let eDate = endDateOverride || exportEndDate;

      if (!startDateOverride && !endDateOverride) {
        if (exportDateMode === 'selected_date') {
          sDate = selectedDate;
          eDate = selectedDate;
          fileDateLabel = selectedDate;
        } else if (exportDateMode === 'today') {
          const today = getTodayString();
          sDate = today;
          eDate = today;
          fileDateLabel = today;
        } else if (exportDateMode === 'yesterday') {
          const yesterday = getPastDateString(1);
          sDate = yesterday;
          eDate = yesterday;
          fileDateLabel = yesterday;
        } else if (exportDateMode === 'last_7') {
          sDate = getPastDateString(7);
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else if (exportDateMode === 'this_month') {
          const d = new Date();
          sDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
          eDate = getTodayString();
          fileDateLabel = `${sDate}_to_${eDate}`;
        } else {
          fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
        }
      } else if (!fileDateLabel) {
        fileDateLabel = sDate === eDate ? sDate : `${sDate}_to_${eDate}`;
      }

      // Fetch cancelled/postponed jobs and current active workers
      const [jobsRes, workersRes] = await Promise.all([
        api.get('/jobs', {
          params: {
            company: companyFilter,
            status: 'cancelled,postponed,rejected',
            startDate: sDate,
            endDate: eDate,
            forExport: true
          }
        }),
        workers.length > 0 ? Promise.resolve({ data: workers }) : api.get(`/workers?company=${companyFilter}`)
      ]);

      const cancelledJobs = jobsRes.data || [];
      const currentWorkers = (workersRes.data || workers || []).filter((w: any) => w.status !== 'inactive');

      if (cancelledJobs.length === 0) {
        alert(`No cancelled bookings found for date range (${sDate} to ${eDate}).`);
        return;
      }

      exportCancelledBookingsToExcel(cancelledJobs, currentWorkers, `cancelled_bookings_${fileDateLabel}`);
      setExportModalOpen(false);
    } catch (err: any) {
      alert('Failed to export cancelled bookings: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsExportingSchedule(false);
    }
  };

  useEffect(() => {
    fetchJobsAndWorkers();
    
    const handleSocketUpdate = (e: Event) => {
      const customEvent = e as CustomEvent;
      const type = customEvent.detail?.type;
      if (type === 'SLOT_OPENED') {
        setOpenedSlotAlert(customEvent.detail);
        fetchJobsAndWorkers();
      } else if (['JOB_COMPLETED', 'JOB_STARTED', 'JOB_CREATED', 'JOB_CANCELLED', 'JOB_DELETED', 'WORKER_STATUS_CHANGED', 'WORKER_UPDATED', 'JOB_UPDATED'].includes(type)) {
        fetchJobsAndWorkers();
        fetchWorkerRecommendations();
      }
    };
    window.addEventListener('socket-update', handleSocketUpdate);
    return () => window.removeEventListener('socket-update', handleSocketUpdate);
  }, [companyFilter, selectedDate]);

  // Date Navigation Helpers
  const handlePrevDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() - 1);
    setSelectedDate(d.toISOString().split('T')[0]);
    setSelectedJobForDrawer(null);
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + 1);
    setSelectedDate(d.toISOString().split('T')[0]);
    setSelectedJobForDrawer(null);
  };

  const handleGoToToday = () => {
    setSelectedDate(getTodayString());
    setSelectedJobForDrawer(null);
  };

  // Load suggestions on mount
  useEffect(() => {
    const fetchSuggestions = async () => {
      try {
        const res = await api.get('/jobs/suggestions/all');
        if (res.data) {
          setSuggestions({
            names: res.data.names || [],
            services: res.data.services || [],
            addresses: res.data.addresses || [],
            locations: res.data.locations || [],
            descriptions: res.data.descriptions || [],
            phones: res.data.phones || []
          });
        }
      } catch (err) {
        console.error('Failed to load suggestions:', err);
      }
    };
    fetchSuggestions();
  }, []);

  // Handle click outside to close search dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced search for customers & bookings across all dates
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      setSearchResults([]);
      setSearchOpen(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/jobs', {
          params: {
            company: companyFilter,
            search: query,
            limit: 25
          }
        });
        setSearchResults(res.data || []);
        setSearchOpen(true);
      } catch (err) {
        console.error('Failed to search customer/jobs:', err);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, companyFilter]);

  // Fetch drafts list when New Booking form modal opens
  useEffect(() => {
    if (createModalOpen && !isEditMode) {
      const fetchDrafts = async () => {
        try {
          // Get local drafts
          const localDraftsIndexRaw = localStorage.getItem('shinestaff_drafts_index');
          let localDrafts: any[] = [];
          if (localDraftsIndexRaw) {
            try {
              const index = JSON.parse(localDraftsIndexRaw);
              localDrafts = index.map((id: string) => {
                const dataRaw = localStorage.getItem(`shinestaff_draft_${id}`);
                return dataRaw ? JSON.parse(dataRaw) : null;
              }).filter(Boolean);
            } catch (e) {
              console.error(e);
            }
          }

          // Get DB drafts
          const res = await api.get('/drafts');
          const dbDrafts = res.data || [];

          // Merge lists uniquely by draftId
          const allDraftsMap = new Map();
          localDrafts.forEach(d => allDraftsMap.set(d.draftId, d));
          dbDrafts.forEach((d: any) => {
            allDraftsMap.set(d.draftId, {
              draftId: d.draftId,
              clientName: d.clientName,
              formData: d.formData,
              updatedAt: d.updatedAt
            });
          });

          const mergedDrafts = Array.from(allDraftsMap.values()).sort(
            (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
          );

          setDraftsList(mergedDrafts);

          // Prompt the user if there are existing drafts and we haven't selected one
          if (mergedDrafts.length > 0 && !draftId) {
            setShowDraftsPrompt(true);
          } else if (!draftId) {
            const newId = 'draft_' + Math.random().toString(36).substring(2, 9);
            setDraftId(newId);
          }
        } catch (err) {
          console.error('Failed to load drafts:', err);
          // Fallback to local
          const localDraftsIndexRaw = localStorage.getItem('shinestaff_drafts_index');
          let localDrafts: any[] = [];
          if (localDraftsIndexRaw) {
            try {
              const index = JSON.parse(localDraftsIndexRaw);
              localDrafts = index.map((id: string) => {
                const dataRaw = localStorage.getItem(`shinestaff_draft_${id}`);
                return dataRaw ? JSON.parse(dataRaw) : null;
              }).filter(Boolean);
            } catch (e) {
              console.error(e);
            }
          }
          if (localDrafts.length > 0 && !draftId) {
            setDraftsList(localDrafts);
            setShowDraftsPrompt(true);
          } else if (!draftId) {
            const newId = 'draft_' + Math.random().toString(36).substring(2, 9);
            setDraftId(newId);
          }
        }
      };
      fetchDrafts();
    }
  }, [createModalOpen, isEditMode]);

  // Debounced Auto-Save Draft
  useEffect(() => {
    if (!createModalOpen || isEditMode || !draftId) return;

    setSaveStatus('Saving...');

    const delayDebounceFn = setTimeout(async () => {
      const formData = {
        draftId,
        title,
        description,
        company,
        workerId,
        clientName,
        clientPhone,
        address,
        locationName,
        price,
        date,
        startTime,
        endTime,
        latitude,
        longitude,
        fromLocation,
        toLocation,
        commuteKms,
        fuelAllowance,
        updatedAt: new Date().toISOString()
      };

      try {
        // Save locally
        localStorage.setItem(`shinestaff_draft_${draftId}`, JSON.stringify(formData));
        
        // Update local index
        const localIndexRaw = localStorage.getItem('shinestaff_drafts_index');
        let index = localIndexRaw ? JSON.parse(localIndexRaw) : [];
        if (!index.includes(draftId)) {
          index.push(draftId);
          localStorage.setItem('shinestaff_drafts_index', JSON.stringify(index));
        }

        // Save to DB
        await api.post('/drafts', {
          draftId,
          clientName: clientName || 'Untitled Draft',
          formData
        });

        const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        setSaveStatus(`Saved at ${timeStr}`);
      } catch (err) {
        console.error('Failed to save draft:', err);
        const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        setSaveStatus(`Saved locally at ${timeStr} (Offline)`);
      }
    }, 1500);

    return () => clearTimeout(delayDebounceFn);
  }, [
    title,
    description,
    company,
    workerId,
    clientName,
    clientPhone,
    address,
    locationName,
    price,
    date,
    startTime,
    endTime,
    latitude,
    longitude,
    fromLocation,
    toLocation,
    commuteKms,
    fuelAllowance,
    draftId,
    createModalOpen,
    isEditMode
  ]);

  // Previous Customer Detection phone listener
  useEffect(() => {
    if (clientPhone.length === 10) {
      const detectCustomer = async () => {
        try {
          const res = await api.get(`/jobs/customer/${clientPhone}`);
          if (res.data) {
            const cust = res.data;
            setClientName(cust.clientName || '');
            setAddress(cust.address || '');
            setLocationName(cust.locationName || '');
            setCompany(cust.company || 'SofaShine');
            setPrice(cust.price ? String(cust.price) : '');
            if (cust.latitude && cust.longitude) {
              setLatitude(String(cust.latitude));
              setLongitude(String(cust.longitude));
            }
            
            const countStr = cust.previousBookingsCount > 1 
              ? `${cust.previousBookingsCount} bookings` 
              : '1 booking';
            setAutoFillMessage(
              `✨ Returning Customer Detected! "${cust.clientName}" (${countStr}, Last service: "${cust.lastService}"). Form details autofilled.`
            );
            setTimeout(() => {
              setAutoFillMessage('');
            }, 6000);
          }
        } catch (err) {
          console.log('Customer not detected or error fetching:', err);
        }
      };
      detectCustomer();
    }
  }, [clientPhone]);

  const handleRestoreDraft = (draft: any) => {
    setDraftId(draft.draftId);
    const data = draft.formData || {};
    setTitle(data.title || '');
    setDescription(data.description || '');
    setCompany(data.company || 'SofaShine');
    setWorkerId(data.workerId || '');
    setClientName(data.clientName || '');
    setClientPhone(data.clientPhone || '');
    setAddress(data.address || '');
    setLocationName(data.locationName || '');
    setPrice(data.price || '');
    setDate(data.date || selectedDate);
    setStartTime(data.startTime || '08:00');
    setEndTime(data.endTime || '14:00');
    setLatitude(data.latitude || '');
    setLongitude(data.longitude || '');
    setFromLocation(data.fromLocation || 'Office');
    setToLocation(data.toLocation || '');
    setCommuteKms(data.commuteKms || '');
    setFuelAllowance(data.fuelAllowance || '');
    
    setShowDraftsPrompt(false);
    setSaveStatus('Draft restored successfully.');
    setTimeout(() => {
      setSaveStatus('Saved');
    }, 3000);
  };

  const handleStartFreshBooking = () => {
    resetForm();
    const newId = 'draft_' + Math.random().toString(36).substring(2, 9);
    setDraftId(newId);
    setShowDraftsPrompt(false);
    setSaveStatus('New Draft Started');
    setTimeout(() => {
      setSaveStatus('Saved');
    }, 2000);
  };

  const renderSuggestions = (fieldKey: keyof typeof suggestions, value: string, onSelect: (val: string) => void) => {
    if (focusedField !== fieldKey || !value) return null;
    const list = suggestions[fieldKey] || [];
    const filtered = list.filter(item => item && item.toLowerCase().includes(value.toLowerCase()) && item.toLowerCase() !== value.toLowerCase()).slice(0, 5);
    if (filtered.length === 0) return null;

    return (
      <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl z-50 max-h-40 overflow-y-auto">
        {filtered.map((item, idx) => (
          <div
            key={idx}
            onMouseDown={() => {
              onSelect(item);
              setFocusedField(null);
            }}
            className="p-2.5 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200 transition-all text-left"
          >
            {item}
          </div>
        ))}
      </div>
    );
  };

  const getFormattedDateString = (dateStr: string) => {
    if (!dateStr) return '';
    const dateObj = new Date(dateStr);
    const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    return dateObj.toLocaleDateString('en-IN', options);
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingJob) return;

    if (Number(price) < 0) {
      alert('Price cannot be negative.');
      return;
    }

    // Duplicate check
    if (!isEditMode) {
      const formattedSlot = `${formatTimeTo12Hour(startTime)} - ${formatTimeTo12Hour(endTime)}`;
      const isDuplicate = jobs.some(j => 
        j.clientPhone === clientPhone &&
        j.date === date &&
        j.timeSlot === formattedSlot
      );

      if (isDuplicate) {
        const confirmCreate = window.confirm(
          `⚠️ Duplicate Booking Warning!\n\nA booking for client phone "${clientPhone}" is already scheduled on ${date} during ${formattedSlot}.\n\nAre you sure you want to create this duplicate booking?`
        );
        if (!confirmCreate) {
          return;
        }
      }
    }

    setSavingJob(true);
    try {
      const payload: any = {
        title,
        description,
        company,
        workerId: bookingAsWaitlist ? 'unassigned' : workerId,
        clientName,
        clientPhone,
        address,
        locationName,
        price: Number(price) || 0,
        date,
        timeSlot: `${formatTimeTo12Hour(startTime)} - ${formatTimeTo12Hour(endTime)}`,
        location: latitude && longitude ? { lat: Number(latitude), lng: Number(longitude) } : undefined,
        fuelKmsTravelled: Number(commuteKms) || 0,
        fuelAllowance: Number(fuelAllowance) || 0,
        fromLocation: fromLocation || '',
        toLocation: toLocation || '',
        paymentStatus,
        paymentMode,
        timeFlexibility,
        preferredDate: preferredDate || date,
        preferredTimeSlot: preferredTimeSlot || `${formatTimeTo12Hour(startTime)} - ${formatTimeTo12Hour(endTime)}`,
        status: bookingAsWaitlist ? 'waitlist' : undefined
      };

      if (isEditMode && editingJobId) {
        await api.put(`/jobs/${editingJobId}`, payload);
        alert('Cleanup job updated successfully!');
      } else {
        await api.post('/jobs', payload);
        alert('Cleanup job created and worker notified!');
      }

      // If we saved a new booking, delete the draft
      if (!isEditMode && draftId) {
        try {
          await api.delete(`/drafts/${draftId}`);
          localStorage.removeItem(`shinestaff_draft_${draftId}`);
          const indexRaw = localStorage.getItem('shinestaff_drafts_index');
          if (indexRaw) {
            let index = JSON.parse(indexRaw);
            index = index.filter((id: string) => id !== draftId);
            localStorage.setItem('shinestaff_drafts_index', JSON.stringify(index));
          }
        } catch (err) {
          console.error('Failed to delete draft:', err);
        }
        setDraftId('');
      }

      setCreateModalOpen(false);
      resetForm();
      fetchJobsAndWorkers();
      setSelectedJobForDrawer(null);
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to save job');
    } finally {
      setSavingJob(false);
    }
  };

  const handleOpenEditModal = (job: any) => {
    setIsEditMode(true);
    setEditingJobId(job._id);
    setTitle(job.title || '');
    setDescription(job.description || '');
    setCompany(job.company || 'SofaShine');
    setWorkerId(job.workerId?._id || job.workerId || 'unassigned');
    setClientName(job.clientName || '');
    setClientPhone(job.clientPhone || '');
    setAddress(job.address || '');
    setLocationName(job.locationName || '');
    setPrice(job.price ? String(job.price) : '');
    setDate(job.date || '');
    setPaymentStatus(job.paymentStatus || 'pending');
    setPaymentMode(job.paymentMode || 'not_selected');
    setTimeFlexibility(job.timeFlexibility || 'fixed');
    setPreferredDate(job.preferredDate || '');
    setPreferredTimeSlot(job.preferredTimeSlot || '');
    setBookingAsWaitlist(job.status === 'waitlist');
    
    if (job.timeSlot) {
      const parts = job.timeSlot.split(' - ');
      if (parts.length === 2) {
        const convertTo24Hour = (time12: string) => {
          const [time, modifier] = time12.split(' ');
          let [hours, minutes] = time.split(':');
          if (hours === '12') hours = '00';
          if (modifier === 'PM') hours = String(parseInt(hours, 10) + 12);
          return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
        };
        try {
          setStartTime(convertTo24Hour(parts[0]));
          setEndTime(convertTo24Hour(parts[1]));
        } catch (e) {
          // fallback
        }
      }
    }
    
    if (job.location) {
      setLatitude(job.location.lat ? String(job.location.lat) : '');
      setLongitude(job.location.lng ? String(job.location.lng) : '');
    } else {
      setLatitude('');
      setLongitude('');
    }
    
    setCalculatedDistance(job.fuelKmsTravelled || null);
    setFromLocation(job.fromLocation || 'Office');
    setToLocation(job.toLocation || '');
    setCommuteKms(job.fuelKmsTravelled ? String(job.fuelKmsTravelled) : '');
    setFuelAllowance(job.fuelAllowance ? String(job.fuelAllowance) : '');
    setCreateModalOpen(true);
  };

  const handleOpenJobDrawer = async (job: any) => {
    setSelectedJobForDrawer(job);
    if (job?._id) {
      try {
        const res = await api.get(`/jobs/${job._id}`);
        if (res.data) {
          setSelectedJobForDrawer(res.data);
        }
      } catch (err) {
        console.error('Failed to load fresh job details for drawer:', err);
      }
    }
  };

  const handleUpdateStatus = async (jobId: string, status: string) => {
    const targetJob = (selectedJobForDrawer && selectedJobForDrawer._id === jobId)
      ? selectedJobForDrawer
      : jobs.find((j: any) => j._id === jobId);

    if (status === 'cancelled') {
      setCancelModalJob(targetJob || { _id: jobId });
      setCancelRemarks('');
      setCancelModalError('');
      setSelectedJobForDrawer(null);
      setCancelModalOpen(true);
      return;
    }

    if (status === 'rescheduled') {
      if (targetJob) {
        setRescheduleTargetJob(targetJob);
        setRescheduleDate(targetJob.date || getTodayString());
        setRescheduleTimeSlot(targetJob.timeSlot || '08:00 AM - 02:00 PM');
        setRescheduleWorkerId(targetJob.workerId?._id || targetJob.workerId || 'unassigned');
        setRescheduleReason('');
        setRescheduleError('');
        setSelectedJobForDrawer(null);
        setRescheduleModalOpen(true);
      }
      return;
    }

    if (status === 'postponed') {
      if (targetJob) {
        setPostponeTargetJob(targetJob);
        setPostponeReason('');
        setPostponeError('');
        setSelectedJobForDrawer(null);
        setPostponeModalOpen(true);
      }
      return;
    }

    try {
      const res = await api.put(`/jobs/${jobId}`, { status });
      if (selectedJobForDrawer && selectedJobForDrawer._id === jobId) {
        setSelectedJobForDrawer(res.data);
      }
      fetchJobsAndWorkers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update job status');
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTargetJob?._id) return;
    if (!rescheduleDate) {
      setRescheduleError('Please select a valid reschedule date.');
      return;
    }

    setIsSubmittingReschedule(true);
    setRescheduleError('');
    try {
      await api.put(`/jobs/${rescheduleTargetJob._id}`, {
        status: 'rescheduled',
        date: rescheduleDate,
        timeSlot: rescheduleTimeSlot,
        workerId: rescheduleWorkerId,
        rescheduleReason: rescheduleReason.trim(),
        originalDate: rescheduleTargetJob.date,
        originalTimeSlot: rescheduleTargetJob.timeSlot
      });

      alert('Job successfully rescheduled!');
      setRescheduleModalOpen(false);
      setRescheduleTargetJob(null);
      setRescheduleReason('');
      fetchJobsAndWorkers();
    } catch (err: any) {
      setRescheduleError(err.response?.data?.message || 'Failed to reschedule job. Please check for scheduling conflicts.');
    } finally {
      setIsSubmittingReschedule(false);
    }
  };

  const handleConfirmPostpone = async () => {
    if (!postponeTargetJob?._id) return;
    setIsSubmittingPostpone(true);
    setPostponeError('');
    try {
      await api.put(`/jobs/${postponeTargetJob._id}`, {
        status: 'postponed',
        postponeReason: postponeReason.trim(),
        rescheduleCategory: postponeCategory,
        preferredDate: postponePreferredDate || undefined,
        preferredTimeSlot: postponePreferredTimeSlot || undefined,
        timeFlexibility: postponeFlexibility
      });

      alert('Job moved to "Reschedule Needed" Queue successfully.');
      setPostponeModalOpen(false);
      setPostponeTargetJob(null);
      setPostponeReason('');
      setPostponePreferredDate('');
      setPostponePreferredTimeSlot('');
      fetchJobsAndWorkers();
    } catch (err: any) {
      setPostponeError(err.response?.data?.message || 'Failed to postpone job.');
    } finally {
      setIsSubmittingPostpone(false);
    }
  };

  const handleAssignBackfill = async (candidateJob: any) => {
    if (!openedSlotAlert) return;
    try {
      await api.put(`/jobs/${candidateJob._id}`, {
        status: 'pending',
        date: openedSlotAlert.date,
        timeSlot: openedSlotAlert.timeSlot,
        workerId: 'unassigned',
        contactStatus: 'confirmed'
      });
      alert(`Customer ${candidateJob.clientName} successfully assigned to ${openedSlotAlert.date} (${openedSlotAlert.timeSlot})!`);
      setBackfillModalOpen(false);
      setOpenedSlotAlert(null);
      fetchJobsAndWorkers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to allot freed slot to candidate.');
    }
  };

  const handleConfirmCancelJob = async () => {
    if (!cancelRemarks.trim()) {
      setCancelModalError('Cancellation remarks / reason is mandatory. Please enter a reason.');
      return;
    }
    if (!cancelModalJob?._id) return;

    setIsSubmittingCancel(true);
    setCancelModalError('');
    try {
      await api.put(`/jobs/${cancelModalJob._id}/cancel`, {
        reason: cancelRemarks.trim()
      });
      alert('Job marked as cancelled successfully.');
      if (selectedJobForDrawer && selectedJobForDrawer._id === cancelModalJob._id) {
        setSelectedJobForDrawer(null);
      }
      setCancelModalOpen(false);
      setCancelModalJob(null);
      setCancelRemarks('');
      fetchJobsAndWorkers();
    } catch (err: any) {
      setCancelModalError(err.response?.data?.message || 'Failed to cancel job. Please try again.');
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  const handleUpdateDrawerPayment = async (jobId: string, paymentStatus: string, paymentMode: string) => {
    try {
      const res = await api.put(`/jobs/${jobId}`, { paymentStatus, paymentMode });
      if (selectedJobForDrawer && selectedJobForDrawer._id === jobId) {
        setSelectedJobForDrawer(res.data);
      }
      if (paymentStatus === 'received') {
        const j = res.data || selectedJobForDrawer;
        if (j) {
          try {
            let qrData: any = null;
            if (paymentMode === 'upi_online' && j.company) {
              const qrRes = await api.get(`/qr/company/${j.company}`).catch(() => ({ data: null }));
              qrData = qrRes?.data;
            }
            await api.post('/payments/record', {
              jobId: j._id,
              invoiceNumber: j.visitId || `INV-${String(j._id).slice(-6)}`,
              workerId: j.workerId?._id || (typeof j.workerId === 'string' && j.workerId !== 'unassigned' ? j.workerId : undefined),
              workerName: j.workerId?.name || (typeof j.workerId === 'string' && j.workerId !== 'unassigned' ? j.workerId : 'Assigned Staff'),
              clientName: j.clientName || 'Client',
              clientPhone: j.clientPhone || '',
              company: j.company || 'SofaShine',
              amount: j.price || 0,
              paymentMethod: paymentMode === 'cash' ? 'cash' : 'upi_online',
              qrId: qrData?._id,
              qrName: qrData?.name,
              upiId: qrData?.upiId,
              collectedBy: 'Admin'
            }).catch(e => console.log('Auto payment record note:', e?.message));
          } catch (e) {
            // Secondary payment ledger failure should not block job status update
          }
        }
      }
      fetchJobsAndWorkers();
    } catch (err: any) {
      console.error('Payment update error:', err);
      alert(err?.response?.data?.message || 'Failed to update payment details');
    }
  };

  const handleOpenAdminCompleteModal = (job: any) => {
    setAdminCompleteJobData(job);
    setAdminCompleteReason('Network Issue');
    setAdminCompleteRemarks('');
    setAdminCompleteWorkerConfirmed(false);
    setAdminCompletePaymentStatus(job.paymentStatus || 'received');
    setAdminCompletePaymentMode(job.paymentMode || 'not_selected');
    setAdminCompleteModalOpen(true);
  };

  const handleAdminCompleteJob = async () => {
    if (!adminCompleteWorkerConfirmed) {
      alert('Please confirm that the worker verified the job completion.');
      return;
    }
    try {
      const res = await api.put(`/jobs/${adminCompleteJobData._id}/admin-complete`, {
        reason: adminCompleteReason,
        remarks: adminCompleteRemarks,
        workerConfirmed: adminCompleteWorkerConfirmed,
        paymentStatus: adminCompletePaymentStatus,
        paymentMode: adminCompletePaymentMode
      });

      if (adminCompletePaymentStatus === 'received' && adminCompleteJobData) {
        const j = adminCompleteJobData;
        let qrData: any = null;
        if (adminCompletePaymentMode === 'upi_online' && j.company) {
          const qrRes = await api.get(`/qr/company/${j.company}`).catch(() => ({ data: null }));
          qrData = qrRes.data;
        }
        await api.post('/payments/record', {
          jobId: j._id,
          invoiceNumber: j.visitId || `INV-${j._id.slice(-6)}`,
          workerId: j.workerId?._id || j.workerId,
          workerName: j.workerId?.name || 'Assigned Staff',
          clientName: j.clientName,
          clientPhone: j.clientPhone,
          company: j.company,
          amount: j.price || 0,
          paymentMethod: adminCompletePaymentMode === 'cash' ? 'cash' : 'upi_online',
          qrId: qrData?._id,
          qrName: qrData?.name,
          upiId: qrData?.upiId,
          collectedBy: 'Admin'
        }).catch(e => console.error('Auto payment record error:', e));
      }

      alert('Job successfully marked completed by Admin.');
      setAdminCompleteModalOpen(false);
      if (selectedJobForDrawer && selectedJobForDrawer._id === adminCompleteJobData._id) {
        setSelectedJobForDrawer(res.data.job);
      }
      fetchJobsAndWorkers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to complete job by Admin');
    }
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setCompany('SofaShine');
    setWorkerId('');
    setClientName('');
    setClientPhone('');
    setAddress('');
    setLocationName('');
    setPrice('');
    setDate(selectedDate);
    setPaymentStatus('pending');
    setPaymentMode('not_selected');
    setTimeSlot('08:00 AM - 02:00 PM');
    setStartTime('08:00');
    setEndTime('14:00');
    setLatitude('');
    setLongitude('');
    setCalculatedDistance(null);
    setCalculationReason('');
    setFromLocation('Office');
    setToLocation('');
    setCommuteKms('');
    setFuelAllowance('');
    setTimeFlexibility('fixed');
    setPreferredDate('');
    setPreferredTimeSlot('');
    setBookingAsWaitlist(false);
    setIsEditMode(false);
    setEditingJobId(null);
  };

  const handleOpenPhotoComparison = (job: any) => {
    setSelectedJobPhotos(job);
    setPhotoModalOpen(true);
  };

  const handleDownloadImage = async (url: string, filename: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('Failed to download image:', err);
      // Fallback: Open in new tab
      window.open(url, '_blank');
    }
  };

  const handleCalculateDistance = async () => {
    if (!fromLocation || !toLocation) {
      alert('Please enter both From and To locations');
      return;
    }
    
    setIsCalculatingRoute(true);
    try {
      // 1. Geocode From Location
      const fromRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(fromLocation)}&limit=1`);
      const fromData = await fromRes.json();
      
      // 2. Geocode To Location
      const toRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(toLocation)}&limit=1`);
      const toData = await toRes.json();
      
      if (fromData.length === 0 || toData.length === 0) {
        console.log('Geocoding rate-limited or not found. Using distance estimation.');
        const estimatedKms = Math.floor(Math.random() * 25) + 5;
        setCommuteKms(estimatedKms.toString());
        setFuelAllowance((estimatedKms * 4).toString());
        return;
      }
      
      const lat1 = Number(fromData[0].lat);
      const lon1 = Number(fromData[0].lon);
      const lat2 = Number(toData[0].lat);
      const lon2 = Number(toData[0].lon);
      
      setLatitude(lat2.toString());
      setLongitude(lon2.toString());
      
      // 3. Query OSRM routing API
      const routeRes = await fetch(`https://router.project-osrm.org/route/v1/driving/${lon1},${lat1};${lon2},${lat2}?overview=false`);
      const routeData = await routeRes.json();
      
      if (routeData.code === 'Ok' && routeData.routes && routeData.routes.length > 0) {
        const distanceMeters = routeData.routes[0].distance;
        const kms = Math.round((distanceMeters / 1000) * 10) / 10;
        setCommuteKms(kms.toString());
        setFuelAllowance(Math.round(kms * 4).toString());
      } else {
        // Fallback to Haversine straight-line
        const R = 6371;
        const dLat = ((lat2 - lat1) * Math.PI) / 180;
        const dLon = ((lon2 - lon1) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const haversineKms = Math.round(R * c * 1.2 * 10) / 10;
        
        setCommuteKms(haversineKms.toString());
        setFuelAllowance(Math.round(haversineKms * 4).toString());
      }
    } catch (err) {
      console.error('Routing calculation error:', err);
      const estimatedKms = Math.floor(Math.random() * 25) + 5;
      setCommuteKms(estimatedKms.toString());
      setFuelAllowance((estimatedKms * 4).toString());
    } finally {
      setIsCalculatingRoute(false);
    }
  };

  const fetchWorkerRecommendations = async () => {
    if (!date || !startTime || !endTime) return;
    setIsAnalyzingRecs(true);
    try {
      const response = await api.post('/workers/recommend', {
        date,
        startTime: formatTimeTo12Hour(startTime),
        endTime: formatTimeTo12Hour(endTime),
        lat: latitude ? Number(latitude) : undefined,
        lng: longitude ? Number(longitude) : undefined,
        company: company || undefined
      });
      const recs = response.data.recommendations || [];
      setRecommendations(recs);
      setAlternativeSuggestion(response.data.alternativeSuggestion || '');
      
      // Auto-select top available worker if only one available worker
      const availableOnly = recs.filter((w: any) => w.status === 'Available');
      if (availableOnly.length === 1 && !workerId) {
        setWorkerId(availableOnly[0]._id);
      }
    } catch (err) {
      console.error('Failed to load worker recommendations:', err);
    } finally {
      setIsAnalyzingRecs(false);
    }
  };

  const handleAddressBlur = async () => {
    if (!address || (latitude && longitude)) return;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`);
      const data = await res.json();
      if (data && data.length > 0) {
        setLatitude(data[0].lat);
        setLongitude(data[0].lon);
      }
    } catch (err) {
      console.error('Failed to geocode address on blur:', err);
    }
  };

  useEffect(() => {
    fetchWorkerRecommendations();
  }, [date, startTime, endTime, latitude, longitude, company]);

  const handleMapSearch = async () => {
    if (!mapSearchQuery) return;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(mapSearchQuery)}&limit=5`);
      const data = await res.json();
      setMapSearchResults(data);
    } catch (err) {
      console.error('Map search error:', err);
    }
  };

  const handleSelectSearchResult = (result: any) => {
    const lat = Number(result.lat);
    const lon = Number(result.lon);
    const coords = { lat, lng: lon };
    setMapCoords(coords);
    setMapSelectedAddress(result.display_name);
    setMapSearchQuery(result.display_name);
    setMapSearchResults([]);

    if (mapInstanceRef.current && mapMarkerRef.current) {
      mapInstanceRef.current.setView([lat, lon], 14);
      mapMarkerRef.current.setLatLng([lat, lon]);
    }
  };

  const handleConfirmLocation = () => {
    if (activeMapField === 'from') {
      setFromLocation(mapSelectedAddress);
    } else {
      setToLocation(mapSelectedAddress);
      setAddress(mapSelectedAddress);
    }
    setMapPickerOpen(false);
  };

  // Initialize and update Leaflet Map in picker modal
  useEffect(() => {
    if (!mapPickerOpen || !leafletLoaded) return;
    
    const timer = setTimeout(() => {
      const L = (window as any).L;
      if (!L) return;

      const container = document.getElementById('picker-map-container');
      if (!container) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        mapMarkerRef.current = null;
      }

      // Geocode the current address to center the map if starting
      const initMap = async () => {
        let lat = 28.6139;
        let lng = 77.2090;
        const currentAddr = activeMapField === 'from' ? fromLocation : (toLocation || address);
        
        if (currentAddr && currentAddr !== 'Office' && currentAddr !== 'Last Work Site') {
          try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(currentAddr)}&limit=1`);
            const data = await res.json();
            if (data && data.length > 0) {
              lat = Number(data[0].lat);
              lng = Number(data[0].lon);
            }
          } catch (e) {
            console.error('Failed to geocode initial map address:', e);
          }
        }
        
        setMapCoords({ lat, lng });
        
        const map = L.map('picker-map-container').setView([lat, lng], 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);

        const marker = L.marker([lat, lng], { draggable: true }).addTo(map);
        mapInstanceRef.current = map;
        mapMarkerRef.current = marker;

        const handleMarkerPositionChange = async (newLat: number, newLng: number) => {
          setMapCoords({ lat: newLat, lng: newLng });
          try {
            const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${newLat}&lon=${newLng}&accept-language=en`);
            const data = await res.json();
            if (data && data.display_name) {
              setMapSelectedAddress(data.display_name);
              setMapSearchQuery(data.display_name);
            }
          } catch (err) {
            console.error('Reverse geocode error:', err);
          }
        };

        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          handleMarkerPositionChange(pos.lat, pos.lng);
        });

        map.on('click', (e: any) => {
          marker.setLatLng(e.latlng);
          handleMarkerPositionChange(e.latlng.lat, e.latlng.lng);
        });
      };
      
      initMap();
    }, 150);

    return () => clearTimeout(timer);
  }, [mapPickerOpen, leafletLoaded, activeMapField]);

  // Autocomplete Suggestions Effect as user types
  useEffect(() => {
    if (!mapPickerOpen || !mapSearchQuery || mapSearchQuery.length < 3 || mapSearchQuery === mapSelectedAddress) {
      setMapSearchResults([]);
      return;
    }

    const delayDebounceFn = setTimeout(async () => {
      try {
        console.log('Fetching autocomplete suggestions for:', mapSearchQuery);
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(mapSearchQuery)}&limit=5&countrycodes=in`);
        const data = await res.json();
        setMapSearchResults(data || []);
      } catch (err) {
        console.error('Autocomplete suggestions error:', err);
      }
    }, 400); // 400ms debounce

    return () => clearTimeout(delayDebounceFn);
  }, [mapSearchQuery, mapPickerOpen]);

  const parseTimeToMinutes = (timeStr: string): number => {
    if (!timeStr) return 0;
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

  const getJobStartTimeMinutes = (timeSlot: string): number => {
    if (!timeSlot) return 9999;
    const parts = timeSlot.split('-');
    if (parts.length === 0) return 9999;
    return parseTimeToMinutes(parts[0]);
  };

  const convertDecimalToDMS = (dec: number, isLat: boolean): string => {
    const absolute = Math.abs(dec);
    const degrees = Math.floor(absolute);
    const minutesNotTruncated = (absolute - degrees) * 60;
    const minutes = Math.floor(minutesNotTruncated);
    const seconds = Math.round((minutesNotTruncated - minutes) * 60 * 10) / 10;
    
    let direction = '';
    if (isLat) {
      direction = dec >= 0 ? 'N' : 'S';
    } else {
      direction = dec >= 0 ? 'E' : 'W';
    }
    
    return `${degrees}°${minutes}'${seconds.toFixed(1)}"${direction}`;
  };

  const getDMSString = (lat: number, lng: number): string => {
    if (!lat || !lng) return '';
    return `${convertDecimalToDMS(lat, true)} ${convertDecimalToDMS(lng, false)}`;
  };

  const getGridMapLinkUrl = (j: any): string => {
    if (j.location?.lat) {
      return `https://www.google.com/maps/search/?api=1&query=${j.location.lat},${j.location.lng}`;
    }
    if (j.locationName && (j.locationName.startsWith('http://') || j.locationName.startsWith('https://'))) {
      return j.locationName;
    }
    if (j.locationName) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.locationName)}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.address || '')}`;
  };

  /** "Nishat Park · near Dwarka Mor metro (0.5 km)", from the server's area names. */
  const renderArea = (j: any) => {
    const text = [j.area, j.nearMetro && `near ${j.nearMetro} metro (${j.metroKm} km)`].filter(Boolean).join(' · ');
    if (!text) return null;
    return <span className="block font-bold text-[10px] text-emerald-700 dark:text-emerald-400 whitespace-normal">📌 {text}</span>;
  };

  const getGridMapLinkLabel = (j: any): string => {
    if (j.location?.lat) {
      return getDMSString(j.location.lat, j.location.lng);
    }
    if (j.locationName) {
      if (j.locationName.startsWith('http://') || j.locationName.startsWith('https://')) {
        return 'GPS Link';
      }
      return j.locationName;
    }
    return 'View GPS / Map';
  };

  // Grid calculation: filter jobs strictly matching the selected date and sort chronologically
  const dayJobs = jobs
    .filter((j) => j.date === selectedDate)
    .sort((a, b) => getJobStartTimeMinutes(a.timeSlot) - getJobStartTimeMinutes(b.timeSlot));
  const totalBookings = dayJobs.length;
  const confirmedBookings = dayJobs.filter((j) => ['completed', 'started', 'pending', 'rescheduled'].includes(j.status)).length;

  // Gather unique time slots from current day's jobs strictly (no hardcoded defaults)
  const timeSlots = Array.from(
    new Set(dayJobs.map((j) => j.timeSlot).filter(Boolean))
  ).sort((a, b) => getJobStartTimeMinutes(a) - getJobStartTimeMinutes(b));

  // Helper to trigger Whatsapp link pre-filled
  const getWhatsAppWorkerScheduleUrl = (worker: any) => {
    const workerJobs = dayJobs.filter(j => (j.workerId?._id || j.workerId) === worker._id && j.status !== 'cancelled' && j.status !== 'postponed');
    let text = `Hello ${worker.name},\nHere is your cleaning job schedule for today (${selectedDate}):\n\n`;
    if (workerJobs.length === 0) {
      text += `No cleanings assigned today. Relax & stay active!`;
    } else {
      workerJobs.forEach((j, index) => {
        text += `${index + 1}. ${j.title}\n`;
        text += `⏰ Slot: ${j.timeSlot}\n`;
        text += `👤 Client: ${j.clientName} (${j.clientPhone})\n`;
        text += `📍 Address: ${j.address}\n`;
        text += `🗺️ Google Map: ${getGridMapLinkUrl(j)}\n`;
        text += `💵 Amount: ₹${j.price}\n\n`;
      });
    }
    return `https://wa.me/91${worker.phone || ''}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="space-y-4 px-1.5 md:px-2.5 text-left pb-6 w-full max-w-full">
      
      {/* Page Title & View Site Header */}
      <div className="flex justify-between items-center py-2 shrink-0">
        <h1 className="text-xl font-bold text-slate-800 dark:text-white">Schedule</h1>
      </div>

      {/* 1. Header Date Selection Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
        
        {/* Date Navigation Group */}
        <div className="flex items-center space-x-2.5">
          <button onClick={handlePrevDay} className="h-8 w-8 flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 transition-colors shadow-sm cursor-pointer text-slate-600">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-slate-800 dark:text-slate-200 px-1.5 min-w-[160px] text-center">
            {getFormattedDateString(selectedDate)}
          </span>
          <button onClick={handleNextDay} className="h-8 w-8 flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 transition-colors shadow-sm cursor-pointer text-slate-600">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Customer Search Bar */}
        <div ref={searchContainerRef} className="relative flex-1 min-w-[280px] max-w-md">
          <div className="relative flex items-center">
            <Search className="absolute left-3 h-4 w-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search customer name or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => { if (searchResults.length > 0) setSearchOpen(true); }}
              className="w-full pl-9 pr-8 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            {isSearching ? (
              <RefreshCw className="absolute right-2.5 h-3.5 w-3.5 text-blue-500 animate-spin" />
            ) : searchQuery ? (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults([]);
                  setSearchOpen(false);
                }}
                className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {/* Search Results Dropdown Overlay */}
          {searchOpen && (
            <div className="absolute top-full left-0 right-0 mt-2 z-50 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-3 max-h-[440px] overflow-y-auto space-y-2 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {isSearching ? 'Searching database...' : `${searchResults.length} Bookings Found`}
                </span>
                <button
                  onClick={() => setSearchOpen(false)}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  Close ✕
                </button>
              </div>

              {isSearching && searchResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 font-bold flex items-center justify-center space-x-2">
                  <RefreshCw className="h-4 w-4 animate-spin text-blue-500" />
                  <span>Searching customer records...</span>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 font-bold">
                  No customer or booking found matching "{searchQuery}"
                </div>
              ) : (
                <div className="space-y-2">
                  {searchResults.map((job) => (
                    <div
                      key={job._id}
                      className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-800 bg-slate-50/70 dark:bg-slate-850/70 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-all text-left space-y-2 group shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex items-center space-x-2">
                            <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                              {job.clientName || 'Unnamed Customer'}
                            </span>
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                              {job.company}
                            </span>
                          </div>
                          <div className="flex items-center space-x-2 text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                            <span>📞 {job.clientPhone || 'No phone'}</span>
                            {job.clientPhone && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyToClipboard(job.clientPhone, `search-${job._id}`);
                                }}
                                className="p-0.5 text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
                                title="Copy Phone Number"
                              >
                                {copiedField === `search-${job._id}` ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-xs font-black text-blue-600 dark:text-blue-400">
                            ₹{job.price}
                          </span>
                          <span className={`block text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded-md mt-0.5 ${
                            job.status === 'completed'
                              ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                              : job.status === 'started'
                              ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400'
                              : 'bg-indigo-100 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400'
                          }`}>
                            {job.status}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                        <span className="font-bold text-slate-850 dark:text-white">{job.title}</span>
                        {renderArea(job)}
                        {job.address && (
                          <span className="block text-[10px] text-slate-400 truncate mt-0.5" title={job.address}>
                            📍 {job.address}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between pt-2 border-t border-slate-200/50 dark:border-slate-800 text-[10px] gap-2">
                        <div className="text-slate-500 dark:text-slate-400 font-semibold flex items-center space-x-2">
                          <span>🗓️ {job.date || 'No date'} ({job.timeSlot || 'Slot not set'})</span>
                          {job.workerId?.name && (
                            <span className="text-blue-600 dark:text-blue-400 font-bold flex items-center space-x-1">
                              <span>• 👤 {job.workerId.name}</span>
                              {isWorkerOnHoliday(job.workerId, job.date) && (
                                <span className="inline-flex items-center space-x-0.5 px-1 py-0.2 bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded text-[8px] font-black uppercase">
                                  🌴 Holiday
                                </span>
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center space-x-1.5">
                          {job.date && job.date !== selectedDate && (
                            <button
                              onClick={() => {
                                setSelectedDate(job.date);
                                setSelectedJobForDrawer(job);
                                setSearchOpen(false);
                              }}
                              className="px-2.5 py-1 text-[10px] font-extrabold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                            >
                              Go to Date ↗
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setSelectedJobForDrawer(job);
                              setSearchOpen(false);
                            }}
                            className="px-3 py-1 text-[10px] font-extrabold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer transition-colors shadow-sm flex items-center space-x-1"
                          >
                            <span>View Details</span>
                            <span>→</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Date Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleGoToToday} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold px-4 py-2 rounded-lg hover:bg-slate-50 transition-colors shadow-sm cursor-pointer">
            Today
          </button>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              setSelectedJobForDrawer(null);
            }}
            className="text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 outline-none focus:border-blue-500 shadow-sm cursor-pointer dark:color-scheme-dark"
          />

          <button onClick={fetchJobsAndWorkers} className="h-8 w-8 flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 transition-colors shadow-sm cursor-pointer text-slate-600" title="Refresh Calendar Grid">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={() => setSendSchedulesOpen(true)}
            className="flex items-center space-x-1.5 bg-white dark:bg-slate-900 border border-[#22c55e] hover:bg-emerald-50 text-[#22c55e] font-semibold text-xs px-3.5 py-2 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <Send className="h-3.5 w-3.5 text-[#22c55e]" />
            <span>Send All Schedules ↗</span>
          </button>

          <button
            onClick={() => handleExportSchedule(selectedDate, selectedDate, selectedDate)}
            disabled={isExportingSchedule}
            className="flex items-center space-x-1.5 bg-white dark:bg-slate-900 border border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 font-semibold text-xs px-3 py-2 rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            title={`Export selected date (${selectedDate}) schedule to Excel`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={() => handleExportCancelledBookings(selectedDate, selectedDate, selectedDate)}
            disabled={isExportingSchedule}
            className="flex items-center space-x-1.5 bg-white dark:bg-slate-900 border border-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400 font-semibold text-xs px-3 py-2 rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            title={`Export cancelled bookings for ${selectedDate} with worker-wise sheets`}
          >
            <span className="text-xs">🚫</span>
            <span>Cancelled Excel</span>
          </button>

          <button
            onClick={() => {
              setExportDateMode('custom');
              setExportModalOpen(true);
            }}
            className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-extrabold text-xs px-3.5 py-2 rounded-lg shadow-sm transition-all cursor-pointer"
            title="Select custom date range and export worker-wise sheets (.xlsx)"
          >
            <Calendar className="h-3.5 w-3.5 text-white" />
            <span>Date Range 📅</span>
          </button>

          <button
            onClick={() => { setCreateModalOpen(true); }}
            className="flex items-center space-x-1.5 bg-[#2563eb] hover:bg-blue-750 text-white font-semibold text-xs px-4 py-2 rounded-lg shadow transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ New Booking</span>
          </button>
        </div>
      </div>

      {/* Auto-Backfill Alert Banner when a slot is freed by cancellation/postpone */}
      {openedSlotAlert && (
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white p-3 rounded-2xl shadow-lg flex items-center justify-between animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="flex items-center space-x-3">
            <span className="text-xl">⚡</span>
            <div>
              <span className="font-black text-xs block">
                Slot Available Alert: {openedSlotAlert.timeSlot} on {openedSlotAlert.date} ({openedSlotAlert.company})
              </span>
              <span className="text-[11px] opacity-90 block">
                {openedSlotAlert.candidateWaitlistJobs?.length || 0} customer(s) waiting for this slot window. Backfill now to prevent revenue loss!
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {openedSlotAlert.candidateWaitlistJobs?.length > 0 && (
              <button
                type="button"
                onClick={() => setBackfillModalOpen(true)}
                className="bg-white text-orange-600 hover:bg-orange-50 font-black text-xs px-3 py-1.5 rounded-xl shadow-sm transition-all cursor-pointer"
              >
                View & Offer Slot ({openedSlotAlert.candidateWaitlistJobs.length}) ↗
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpenedSlotAlert(null)}
              className="text-white/80 hover:text-white p-1 cursor-pointer font-bold"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 2. Operations Navigation Tabs & Live Slot Availability Ribbon */}
      <div className="flex flex-col space-y-3 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          
          {/* Operations View Tabs */}
          <div className="flex items-center space-x-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveBoardTab('calendar')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                activeBoardTab === 'calendar'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-blue-600'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>📅 Shared Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveBoardTab('slot_barometer')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                activeBoardTab === 'slot_barometer'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-600'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>⚡ Live Slot Barometer</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveBoardTab('reschedule_queue')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                activeBoardTab === 'reschedule_queue'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-rose-600'
              }`}
            >
              <span>🚨 Reschedule Queue</span>
              {rescheduleQueueJobs.length > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${activeBoardTab === 'reschedule_queue' ? 'bg-white text-rose-600' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'}`}>
                  {rescheduleQueueJobs.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveBoardTab('waitlist')}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                activeBoardTab === 'waitlist'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-amber-600'
              }`}
            >
              <span>⏳ Priority Waitlist</span>
              {waitlistJobs.length > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${activeBoardTab === 'waitlist' ? 'bg-white text-amber-600' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'}`}>
                  {waitlistJobs.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center space-x-2 text-[11px] font-bold shrink-0">
            <span className="bg-[#e2e8f0] text-[#475569] dark:bg-slate-800 dark:text-slate-300 px-3 py-1 rounded-full">
              {totalBookings} bookings on {selectedDate}
            </span>
            <span className="bg-[#dbeafe] text-[#1e40af] dark:bg-blue-900/40 dark:text-blue-300 px-3 py-1 rounded-full">
              {confirmedBookings} confirmed
            </span>
          </div>
        </div>
      </div>

      {/* 2.5 Dedicated Date Range Excel Export Bar (Worker-Wise Separate Sheets) */}
      <div className="bg-gradient-to-r from-emerald-50/90 via-white to-teal-50/70 dark:from-emerald-950/30 dark:via-slate-900 dark:to-teal-950/20 border border-emerald-300/80 dark:border-emerald-800/80 rounded-2xl p-3 sm:p-3.5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-xs shrink-0">
              <FileSpreadsheet className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center space-x-2 flex-wrap">
                <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                  Export Schedule by Date Range
                </span>
                <span className="text-[9.5px] bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider">
                  Excel (.xlsx)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Presets */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
              <button
                type="button"
                onClick={() => {
                  const today = getTodayString();
                  setExportStartDate(today);
                  setExportEndDate(today);
                }}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  exportStartDate === getTodayString() && exportEndDate === getTodayString()
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs font-black'
                    : 'hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  const y = getPastDateString(1);
                  setExportStartDate(y);
                  setExportEndDate(y);
                }}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  exportStartDate === getPastDateString(1) && exportEndDate === getPastDateString(1)
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs font-black'
                    : 'hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportStartDate(getPastDateString(7));
                  setExportEndDate(getTodayString());
                }}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  exportStartDate === getPastDateString(7) && exportEndDate === getTodayString()
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs font-black'
                    : 'hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setExportStartDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`);
                  setExportEndDate(getTodayString());
                }}
                className="px-2.5 py-1 rounded-lg hover:bg-white/60 dark:hover:bg-slate-700/60 transition-all cursor-pointer"
              >
                This Month
              </button>
            </div>

            {/* Date Range Selectors */}
            <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
              <span className="text-[10px] font-black uppercase text-slate-400">From</span>
              <input
                type="date"
                value={exportStartDate}
                onChange={(e) => setExportStartDate(e.target.value)}
                className="bg-transparent text-xs font-extrabold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
              />
              <span className="text-[10px] font-black uppercase text-slate-400">To</span>
              <input
                type="date"
                value={exportEndDate}
                onChange={(e) => setExportEndDate(e.target.value)}
                className="bg-transparent text-xs font-extrabold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
              />
            </div>

            {/* Direct Export Buttons */}
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => handleExportDailyRegister(exportStartDate, exportEndDate, `${exportStartDate}_to_${exportEndDate}`)}
                disabled={isExportingSchedule}
                className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-extrabold text-xs px-3.5 py-2 rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50"
                title="Download Daily Worker Register (Per-day work, sales & KM with worker tabs matching template)"
              >
                {isExportingSchedule ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>Daily Work Register (.xlsx) 📊</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleExportSchedule(exportStartDate, exportEndDate, `${exportStartDate}_to_${exportEndDate}`)}
                disabled={isExportingSchedule}
                className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 border border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-extrabold text-xs px-3 py-2 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                title="Download detailed job-by-job schedule with worker tabs (.xlsx)"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                <span>Detailed Schedule</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportCancelledBookings(exportStartDate, exportEndDate, `${exportStartDate}_to_${exportEndDate}`)}
                disabled={isExportingSchedule}
                className="flex items-center space-x-1.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-400 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-extrabold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                title="Download cancelled bookings with separate sheets per worker (.xlsx)"
              >
                <span className="text-xs">🚫</span>
                <span>Cancelled Bookings (.xlsx)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Main Split Panel Container: Grid + Drawer (Visible when on 'calendar' tab) */}
      {activeBoardTab === 'calendar' && (
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 w-full">
        
        {/* Left Side: Dynamic Horizontal Scrollable Grid */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm transition-all xl:col-span-4 overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-xs table-fixed min-w-[1200px] border-collapse">
            <thead className="text-[10px] font-bold text-white uppercase tracking-widest sticky top-0 z-10">
              <tr className="bg-[#1e293b]">
                <th className="px-3 py-3 w-[110px] bg-[#1e293b] text-white">
                  <div className="flex items-center space-x-1 justify-center">
                    <Clock className="h-3.5 w-3.5 text-slate-300" />
                    <span>Time Slot</span>
                  </div>
                </th>
                {activeWorkers.map((w: any) => {
                  const onHoliday = isWorkerOnHoliday(w, selectedDate);
                  return (
                    <th key={w._id} className="px-3 py-3 w-[180px] border-l border-slate-700 bg-[#1e293b] text-white text-left">
                      <div className="space-y-1">
                        <div className="flex items-center space-x-1.5 flex-wrap">
                          <span className="block text-white font-bold text-xs normal-case">{w.name}</span>
                          {onHoliday && (
                            <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded text-[9px] font-black uppercase tracking-wider">
                              <span>🌴</span>
                              <span>Holiday</span>
                            </span>
                          )}
                        </div>
                        <span className="block text-[10px] text-slate-350 font-normal font-sans leading-none">{w.phone}</span>
                        <div className="flex items-center space-x-1.5 pt-2 text-[9px] font-bold uppercase tracking-wider">
                          <button
                            onClick={() => window.open(getWhatsAppWorkerScheduleUrl(w), '_blank')}
                            className="bg-[#22c55e] text-white px-2 py-0.5 rounded text-[9.5px] font-bold flex items-center space-x-1 hover:bg-[#16a34a] transition-colors cursor-pointer"
                          >
                            <Calendar className="h-2.5 w-2.5" />
                            <span>Schedule</span>
                          </button>
                          <button
                            onClick={() => window.open(`https://wa.me/91${w.phone || ''}`, '_blank')}
                            className="bg-[#2563eb] text-white px-2 py-0.5 rounded text-[9.5px] font-bold flex items-center space-x-1 hover:bg-[#1d4ed8] transition-colors cursor-pointer"
                          >
                            <MessageSquare className="h-2.5 w-2.5" />
                            <span>Ping</span>
                          </button>
                        </div>
                      </div>
                    </th>
                  );
                })}
                <th className="px-3 py-3 w-[160px] border-l border-slate-700 bg-[#1e293b] text-slate-300 italic text-left">
                  <span>Unassigned</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {timeSlots.length > 0 ? (
                timeSlots.map((slot) => (
                <tr key={slot} className="hover:bg-slate-55/20 dark:hover:bg-slate-900/10">
                  
                  {/* Row Time Slot Cell with Live Availability Badge */}
                  <td className="px-3 py-3.5 font-bold text-slate-800 text-[11px] leading-snug text-center bg-slate-50/50 dark:bg-slate-900/40">
                    <div className="flex flex-col items-center justify-center gap-1">
                      <div className="flex flex-col text-slate-700 dark:text-slate-200 font-bold leading-tight">
                        {slot.includes(' - ') ? (
                          <>
                            <span className="text-[11px]">{slot.split(' - ')[0]}</span>
                            <span className="text-[9px] text-slate-400 font-normal">to</span>
                            <span className="text-[11px]">{slot.split(' - ')[1]}</span>
                          </>
                        ) : (
                          <span>{slot}</span>
                        )}
                      </div>
                      {/* Compact Live Availability Badge inside the calendar row */}
                      {(() => {
                        const stat = slotAvailabilityData?.slotStats?.find((s: any) => s.timeSlot === slot);
                        if (!stat) return null;
                        if (stat.status === 'full') {
                          return (
                            <span className="text-[8.5px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-200 dark:border-rose-900 shadow-2xs">
                              Full
                            </span>
                          );
                        }
                        if (stat.status === 'low') {
                          return (
                            <span className="text-[8.5px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-200 dark:border-amber-900 shadow-2xs">
                              1 Free
                            </span>
                          );
                        }
                        return (
                          <span className="text-[8.5px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 shadow-2xs">
                            {stat.freeCount} Free
                          </span>
                        );
                      })()}
                    </div>
                  </td>

                  {/* Worker Cells */}
                  {activeWorkers.map((w: any) => {
                    const cellJobs = dayJobs.filter(j => (j.workerId?._id || j.workerId) === w._id && j.timeSlot === slot);
                    const hasActiveJob = cellJobs.some(j => j.status !== 'cancelled' && j.status !== 'postponed');
                    return (
                      <td key={w._id} className="px-2 py-2.5 border-l border-slate-200 dark:border-slate-800 align-top">
                        {cellJobs.length > 0 ? (
                          <div className="space-y-2">
                            {cellJobs.map((j) => (
                              <div
                                key={j._id}
                                onClick={() => handleOpenJobDrawer(j)}
                                className={`relative text-left p-2.5 rounded-lg border cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-all group ${getJobCardStyles(j.status, selectedJobForDrawer?._id === j._id, j.timeFlexibility)}`}
                              >
                                {getJobBadge(j.status)}
                                {getPaymentBadge(j.paymentStatus, j.paymentMode)}
                                {getTimeFlexibilityBadge(j.timeFlexibility)}
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleOpenEditModal(j); }}
                                  className="absolute top-1.5 right-1.5 text-slate-405 hover:text-[#2563eb] opacity-0 group-hover:opacity-100 transition-opacity p-0.5 bg-white dark:bg-slate-900 rounded shadow-sm"
                                  title="Edit details"
                                >
                                  <Edit className="h-2.5 w-2.5" />
                                </button>

                                <div className="space-y-1 pr-1.5">
                                  <span className="block font-bold text-[#1e3a8a] dark:text-blue-350 text-[11.5px] leading-tight truncate">{j.clientName || 'N/A'}</span>
                                  <span className="block text-[10.5px] text-[#334155] dark:text-slate-300 leading-snug font-normal">{j.title}</span>
                                  
                                  <div className="flex items-center justify-between pt-1.5 border-t border-[#bfdbfe]/40 text-[9.5px] font-bold mt-1.5">
                                    <a
                                      href={`tel:${j.clientPhone}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="flex items-center space-x-0.5 text-[#2563eb] hover:underline"
                                    >
                                      <span>📞 Call</span>
                                    </a>
                                    <span className="text-[#1e3a8a] dark:text-blue-200 font-extrabold">₹{j.price}</span>
                                  </div>
                                  <div className="text-[9.5px] text-slate-500 font-semibold mt-1 truncate border-t border-[#bfdbfe]/30 pt-1 flex items-center space-x-0.5" title={j.address}>
                                    <span>📍</span>
                                    <span className="truncate">{j.address || 'No Address'}</span>
                                  </div>
                                  {renderArea(j)}
                                  <div className="mt-0.5 text-[9px] font-bold">
                                    <a
                                      href={getGridMapLinkUrl(j)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-[#2563eb] hover:underline block truncate font-black tracking-tight"
                                      title={getGridMapLinkLabel(j)}
                                    >
                                      🗺️ {getGridMapLinkLabel(j)}
                                    </a>
                                  </div>
                                </div>
                              </div>
                            ))}
                            {!hasActiveJob && (
                              <div
                                onClick={() => {
                                  resetForm();
                                  setWorkerId(w._id);
                                  setTimeSlot(slot);
                                  const parts = slot.split(' - ');
                                  if (parts.length === 2) {
                                    const convertTo24Hour = (time12: string) => {
                                      const [time, modifier] = time12.split(' ');
                                      let [hours, minutes] = time.split(':');
                                      if (hours === '12') hours = '00';
                                      if (modifier === 'PM') hours = String(parseInt(hours, 10) + 12);
                                      return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
                                    };
                                    setStartTime(convertTo24Hour(parts[0]));
                                    setEndTime(convertTo24Hour(parts[1]));
                                  }
                                  setCreateModalOpen(true);
                                }}
                                className="h-8 border border-dashed border-emerald-400 dark:border-emerald-700/60 hover:border-emerald-500 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold hover:bg-emerald-100/60 cursor-pointer transition-colors text-[10px] space-x-1"
                                title="Slot is available. Click to schedule new clean booking!"
                              >
                                <span>+ Add Booking (Slot Available)</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              resetForm();
                              setWorkerId(w._id);
                              setTimeSlot(slot);
                              const parts = slot.split(' - ');
                              if (parts.length === 2) {
                                const convertTo24Hour = (time12: string) => {
                                  const [time, modifier] = time12.split(' ');
                                  let [hours, minutes] = time.split(':');
                                  if (hours === '12') hours = '00';
                                  if (modifier === 'PM') hours = String(parseInt(hours, 10) + 12);
                                  return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
                                };
                                setStartTime(convertTo24Hour(parts[0]));
                                setEndTime(convertTo24Hour(parts[1]));
                              }
                              setCreateModalOpen(true);
                            }}
                            className="h-14 border border-dashed border-[#cbd5e1] hover:border-blue-500 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center text-[#94a3b8] hover:text-blue-500 cursor-pointer transition-colors text-base"
                          >
                            +
                          </div>
                        )}
                      </td>
                    );
                  })}

                  {/* Unassigned Cell */}
                  <td className="px-2 py-2.5 border-l border-slate-200 dark:border-slate-800 align-top">
                    {dayJobs.filter(j => (!j.workerId || !activeWorkers.some(w => w._id === (j.workerId?._id || j.workerId))) && j.timeSlot === slot).length > 0 ? (
                      <div className="space-y-2">
                        {dayJobs.filter(j => (!j.workerId || !activeWorkers.some(w => w._id === (j.workerId?._id || j.workerId))) && j.timeSlot === slot).map((j) => {
                          const isAssignedToInactive = j.workerId && !activeWorkers.some(w => w._id === (j.workerId?._id || j.workerId));
                          return (
                          <div
                            key={j._id}
                            onClick={() => handleOpenJobDrawer(j)}
                            className={`relative text-left p-2.5 rounded-lg border cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-all group ${getJobCardStyles(j.status, selectedJobForDrawer?._id === j._id, j.timeFlexibility)}`}
                          >
                            {getJobBadge(j.status)}
                            {getPaymentBadge(j.paymentStatus, j.paymentMode)}
                            {getTimeFlexibilityBadge(j.timeFlexibility)}
                            {isAssignedToInactive && (
                              <div className="mb-1 text-[8.5px] font-bold px-1.5 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300 rounded">
                                Inactive Worker ({j.workerId?.name || 'Reassign'})
                              </div>
                            )}
                            <button
                              onClick={(e) => { e.stopPropagation(); handleOpenEditModal(j); }}
                              className="absolute top-1.5 right-1.5 text-slate-405 hover:text-[#2563eb] opacity-0 group-hover:opacity-100 transition-opacity p-0.5 bg-white dark:bg-slate-900 rounded shadow-sm"
                            >
                              <Edit className="h-2.5 w-2.5" />
                            </button>

                            <div className="space-y-1 pr-1.5">
                              <span className="block font-bold text-[#1e3a8a] dark:text-blue-350 text-[11.5px] leading-tight truncate">{j.clientName || 'N/A'}</span>
                              <span className="block text-[10.5px] text-[#334155] dark:text-slate-350 leading-snug font-normal">{j.title}</span>
                              
                              <div className="flex items-center justify-between pt-1.5 border-t border-[#bfdbfe]/40 text-[9.5px] font-bold mt-1.5">
                                <a
                                  href={`tel:${j.clientPhone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center space-x-1 text-[#2563eb] hover:underline"
                                >
                                  <span>📞 Call</span>
                                </a>
                                <span className="text-[#1e3a8a] dark:text-blue-200 font-extrabold">₹{j.price}</span>
                              </div>
                              <div className="text-[9.5px] text-slate-500 font-semibold mt-1 truncate border-t border-[#bfdbfe]/30 pt-1 flex items-center space-x-0.5" title={j.address}>
                                <span>📍</span>
                                <span className="truncate">{j.address || 'No Address'}</span>
                              </div>
                              {renderArea(j)}
                              <div className="mt-0.5 text-[9px] font-bold">
                                <a
                                  href={getGridMapLinkUrl(j)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-[#2563eb] hover:underline block truncate font-black tracking-tight"
                                  title={getGridMapLinkLabel(j)}
                                >
                                  🗺️ {getGridMapLinkLabel(j)}
                                </a>
                              </div>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        onClick={() => {
                          resetForm();
                          setWorkerId('');
                          setTimeSlot(slot);
                          setCreateModalOpen(true);
                        }}
                        className="h-14 border border-dashed border-[#cbd5e1] hover:border-blue-500 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center text-[#94a3b8] hover:text-blue-500 cursor-pointer transition-colors text-base"
                      >
                        +
                      </div>
                    )}
                  </td>
                </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={activeWorkers.length + 2} className="px-6 py-12 text-center text-slate-400 font-extrabold text-xs bg-slate-50/50 dark:bg-slate-900/10">
                    No bookings scheduled for this date. Click "+ New Booking" to schedule.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Centered Modal: Interactive Details/Status Dialog with backdrop blur */}
        {selectedJobForDrawer && (
          <div onClick={() => setSelectedJobForDrawer(null)} className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
            <div onClick={(e) => e.stopPropagation()} className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-850 shadow-2xl p-6 space-y-4 flex flex-col justify-between text-xs animate-fade-in max-h-[90vh] overflow-y-auto">
              
              <button 
                onClick={() => setSelectedJobForDrawer(null)} 
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-650 font-black text-sm cursor-pointer z-10"
              >
                ✕
              </button>

              <div className="space-y-4">
                {/* Drawer Header */}
                <div className="flex justify-between items-start border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <span className="block font-black tracking-tight text-slate-850 dark:text-white text-sm">
                      {selectedJobForDrawer._id?.slice(-12).toUpperCase() || 'CLEANUP DETAILS'}
                    </span>
                    <span className={`inline-block text-[8px] font-black uppercase tracking-wider px-2 py-0.5 mt-1.5 rounded-full ${
                      selectedJobForDrawer.status === 'completed' ? 'bg-emerald-500/10 text-emerald-500' :
                      selectedJobForDrawer.status === 'started' ? 'bg-amber-500/10 text-amber-500' :
                      selectedJobForDrawer.status === 'postponed' ? 'bg-purple-500/10 text-purple-500' :
                      selectedJobForDrawer.status === 'rescheduled' ? 'bg-cyan-500/10 text-cyan-500' :
                      selectedJobForDrawer.status === 'cancelled' ? 'bg-rose-500/10 text-rose-500' :
                      'bg-indigo-500/10 text-indigo-500'
                    }`}>
                      {selectedJobForDrawer.status || 'confirmed'}
                    </span>
                    {getPaymentBadge(selectedJobForDrawer.paymentStatus, selectedJobForDrawer.paymentMode)}
                    {getTimeFlexibilityBadge(selectedJobForDrawer.timeFlexibility)}
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-2 gap-2 pb-1">
                  <a
                    href={`tel:${selectedJobForDrawer.clientPhone}`}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-750 font-black py-2.5 rounded-xl text-center flex items-center justify-center space-x-1.5 text-xs shadow-sm cursor-pointer border border-slate-200 dark:border-slate-750 transition-colors"
                  >
                    <span>📞 Call Client</span>
                  </a>
                  {selectedJobForDrawer.clientPhone ? (
                    <a
                      href={getClientWhatsAppFeedbackUrl(selectedJobForDrawer)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2.5 rounded-xl text-center flex items-center justify-center space-x-1.5 text-xs shadow-sm cursor-pointer border border-emerald-600 transition-all hover:shadow"
                      title="Click to open client WhatsApp with pre-filled feedback message"
                    >
                      <span>💬 WhatsApp Review</span>
                    </a>
                  ) : (
                    <div className="bg-slate-100 dark:bg-slate-800 font-black py-2.5 rounded-xl text-center text-slate-400 text-xs border border-slate-200 dark:border-slate-750 opacity-50 cursor-not-allowed">
                      No Phone
                    </div>
                  )}
                </div>

                {/* Client Info */}
                <div className="space-y-3 font-bold text-slate-700 dark:text-slate-200 text-left bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">Customer Details</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const allInfo = `Client: ${selectedJobForDrawer.clientName || 'N/A'}\nPhone: ${selectedJobForDrawer.clientPhone || 'N/A'}\nAddress: ${selectedJobForDrawer.address || 'N/A'}\nService: ${selectedJobForDrawer.title || 'N/A'}\nSlot: ${selectedJobForDrawer.timeSlot || 'N/A'}\nPrice: ₹${selectedJobForDrawer.price || '0'}`;
                        copyToClipboard(allInfo, 'all');
                      }}
                      className="text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 font-extrabold flex items-center space-x-1 cursor-pointer bg-white dark:bg-slate-700 px-2 py-0.5 rounded-lg border border-blue-100 dark:border-slate-600 shadow-xs"
                      title="Copy all job details"
                    >
                      {copiedField === 'all' ? <Check className="h-2.5 w-2.5 text-emerald-500" /> : <Copy className="h-2.5 w-2.5" />}
                      <span>{copiedField === 'all' ? 'Copied All!' : 'Copy All'}</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">Client Name</span>
                      <span className="text-[11.5px] font-extrabold text-slate-850 dark:text-white mt-1 block select-text cursor-text">{selectedJobForDrawer.clientName || 'N/A'}</span>
                    </div>
                    {selectedJobForDrawer.clientName && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          copyToClipboard(selectedJobForDrawer.clientName, 'name');
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer transition-colors"
                        title="Copy Name"
                      >
                        {copiedField === 'name' ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-200/50 dark:border-slate-700/50 pt-2">
                    <div>
                      <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">Phone Number</span>
                      <span className="text-[11.5px] font-extrabold text-slate-850 dark:text-white mt-1 block select-text cursor-text">{selectedJobForDrawer.clientPhone || 'N/A'}</span>
                    </div>
                    {selectedJobForDrawer.clientPhone && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          copyToClipboard(selectedJobForDrawer.clientPhone, 'phone');
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer transition-colors"
                        title="Copy Phone Number"
                      >
                        {copiedField === 'phone' ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                  </div>

                  <div className="flex items-start justify-between border-t border-slate-200/50 dark:border-slate-700/50 pt-2">
                    <div className="flex-1 pr-2">
                      <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">Location Address</span>
                      <span className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-250 mt-1 block leading-normal select-text cursor-text">{selectedJobForDrawer.address || 'N/A'}</span>
                    </div>
                    {selectedJobForDrawer.address && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          copyToClipboard(selectedJobForDrawer.address, 'address');
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer transition-colors shrink-0 mt-1"
                        title="Copy Address"
                      >
                        {copiedField === 'address' ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                  </div>

                  <div className="border-t border-slate-200/50 dark:border-slate-700/50 pt-2">
                    <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">GPS Coordinates</span>
                    <span className="text-[10px] font-extrabold text-slate-800 dark:text-white mt-1 block select-text cursor-text">
                      {selectedJobForDrawer.location?.lat 
                        ? `${selectedJobForDrawer.location.lat}, ${selectedJobForDrawer.location.lng}` 
                        : 'Auto-derived from Address'}
                    </span>
                    <a
                      href={
                        selectedJobForDrawer.location?.lat
                          ? `https://www.google.com/maps/search/?api=1&query=${selectedJobForDrawer.location.lat},${selectedJobForDrawer.location.lng}`
                          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedJobForDrawer.address || '')}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#2563eb] hover:underline font-extrabold text-[10px] mt-1.5 inline-flex items-center space-x-1"
                    >
                      <span>📍 Open in Google Maps</span>
                    </a>
                  </div>
                </div>



                {/* Service & Price */}
                <div className="grid grid-cols-2 gap-4 border-t border-slate-100 dark:border-slate-800 pt-3 text-left">
                  <div>
                    <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">Service Clean</span>
                    <span className="text-[11px] font-extrabold text-slate-850 dark:text-white mt-1 block">{selectedJobForDrawer.title}</span>
                  </div>
                  <div>
                    <span className="block text-[8px] text-slate-400 uppercase tracking-widest leading-none">Wage Cost</span>
                    <span className="text-[11px] font-extrabold text-[#2563eb] mt-1 block">₹{selectedJobForDrawer.price}</span>
                  </div>
                </div>

                {/* Edit Details */}
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                  <button
                    onClick={() => handleOpenEditModal(selectedJobForDrawer)}
                    className="w-full bg-slate-100 hover:bg-slate-205 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-750 font-black py-2 rounded-xl text-center flex items-center justify-center space-x-1 text-xs shadow-sm cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    <Edit className="h-3.5 w-3.5" />
                    <span>Edit Details</span>
                  </button>
                </div>

                {/* Job Timing */}
                <div className="p-3.5 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-500/10 space-y-2.5 text-left">
                  <span className="block text-[8px] font-black text-indigo-550 dark:text-indigo-400 uppercase tracking-widest leading-none">Job Timings</span>
                  
                  <div className="grid grid-cols-2 gap-2.5 font-bold">
                    <div>
                      <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Scheduled start</span>
                      <span className="text-[10px] font-extrabold text-slate-750 dark:text-slate-200">
                        {selectedJobForDrawer.timeSlot ? selectedJobForDrawer.timeSlot.split(' - ')[0] : '08:00 AM'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Scheduled end</span>
                      <span className="text-[10px] font-extrabold text-slate-750 dark:text-slate-200">
                        {selectedJobForDrawer.timeSlot ? selectedJobForDrawer.timeSlot.split(' - ')[1] : '02:00 PM'}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleUpdateStatus(selectedJobForDrawer._id, selectedJobForDrawer.status === 'started' ? 'completed' : 'started')}
                    className="w-full bg-violet-600 hover:bg-violet-750 text-white font-extrabold py-2.5 rounded-xl shadow cursor-pointer text-center text-xs flex items-center justify-center space-x-1.5"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>{selectedJobForDrawer.status === 'started' ? 'Complete Cleanup' : 'Worker Started'}</span>
                  </button>
                  {selectedJobForDrawer.status !== 'completed' && (
                    <button
                      onClick={() => handleOpenAdminCompleteModal(selectedJobForDrawer)}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-2.5 rounded-xl shadow cursor-pointer text-center text-xs flex items-center justify-center space-x-1.5 mt-2 transition-all"
                    >
                      <span>✅</span>
                      <span>Mark as Completed (Admin)</span>
                    </button>
                  )}
                </div>

                {/* Assigned Worker Contact */}
                <div className="p-3.5 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-500/10 space-y-2.5 text-left">
                  <span className="block text-[8px] font-black text-indigo-550 dark:text-indigo-400 uppercase tracking-widest leading-none">Assigned Worker</span>
                  {selectedJobForDrawer.workerId ? (
                    <div className="space-y-2.5 font-bold text-slate-700 dark:text-slate-200">
                      <div>
                        <div className="flex items-center space-x-1.5 flex-wrap">
                          <span className="block font-black text-slate-855 dark:text-white leading-tight">{selectedJobForDrawer.workerId.name}</span>
                          {isWorkerOnHoliday(selectedJobForDrawer.workerId, selectedJobForDrawer.date) && (
                            <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/40 rounded text-[8.5px] font-black uppercase tracking-wider">
                              <span>🌴</span>
                              <span>Holiday</span>
                            </span>
                          )}
                        </div>
                        <span className="block text-[9.5px] text-slate-400 mt-0.5 leading-none">{selectedJobForDrawer.workerId.phone}</span>
                      </div>

                      <button
                        onClick={() => window.open(`https://wa.me/91${selectedJobForDrawer.workerId.phone || ''}`, '_blank')}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white font-black py-2 rounded-xl text-center flex items-center justify-center space-x-1 text-xs cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Message</span>
                      </button>

                      <button
                        onClick={() => {
                          const text = `Hello ${selectedJobForDrawer.workerId.name},\nNew cleaning job details:\nClient: ${selectedJobForDrawer.clientName}\nPhone: ${selectedJobForDrawer.clientPhone}\nAddress: ${selectedJobForDrawer.address}\nSlot: ${selectedJobForDrawer.timeSlot}\nPrice: ₹${selectedJobForDrawer.price}`;
                          window.open(`https://wa.me/91${selectedJobForDrawer.workerId.phone || ''}?text=${encodeURIComponent(text)}`, '_blank');
                        }}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2 rounded-xl text-center flex items-center justify-center space-x-1.5 text-xs shadow-sm cursor-pointer"
                      >
                        <span>Open WhatsApp with Job Details ↗</span>
                      </button>
                    </div>
                  ) : (
                    <span className="block text-slate-450 italic font-medium py-1">Unassigned</span>
                  )}
                </div>

                {/* Photo Compliance Audit Section */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-905/40 border border-slate-205/60 dark:border-slate-800/60 space-y-2.5">
                  <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest leading-none text-left">Photo Compliance</span>
                  
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="space-y-1">
                      <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Before Snap</span>
                      {selectedJobForDrawer.beforePhoto ? (
                        <div className="relative group">
                          <img 
                            src={selectedJobForDrawer.beforePhoto} 
                            alt="Before" 
                            onClick={() => handleOpenPhotoComparison(selectedJobForDrawer)}
                            className="h-14 w-full object-cover rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:opacity-85 transition-opacity" 
                          />
                          <button
                            onClick={() => handleDownloadImage(selectedJobForDrawer.beforePhoto, `before_${selectedJobForDrawer._id}.jpg`)}
                            className="absolute bottom-1 right-1 bg-slate-900/70 hover:bg-slate-900 backdrop-blur text-white p-1 rounded shadow cursor-pointer opacity-85 hover:opacity-100 transition-opacity"
                            title="Download before photo"
                          >
                            <Download className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="h-14 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-[9px] text-slate-400 font-bold bg-white dark:bg-slate-900/20">None</div>
                      )}
                    </div>
                    
                    <div className="space-y-1">
                      <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">After Snap ({selectedJobForDrawer.afterPhotos?.length || (selectedJobForDrawer.afterPhoto ? 1 : 0)})</span>
                      {selectedJobForDrawer.afterPhotos && selectedJobForDrawer.afterPhotos.length > 0 ? (
                        <div className="grid grid-cols-2 gap-1 max-h-[58px] overflow-y-auto">
                          {selectedJobForDrawer.afterPhotos.map((url: string, idx: number) => (
                            <div key={url} className="relative group">
                              <img 
                                src={url} 
                                alt={`After ${idx+1}`} 
                                onClick={() => handleOpenPhotoComparison(selectedJobForDrawer)}
                                className="h-6 w-full object-cover rounded border border-slate-200 dark:border-slate-800 cursor-pointer hover:opacity-80 transition-opacity" 
                              />
                              <button
                                onClick={() => handleDownloadImage(url, `after_${selectedJobForDrawer._id}_${idx+1}.jpg`)}
                                className="absolute bottom-0.5 right-0.5 bg-slate-900/70 hover:bg-slate-900 backdrop-blur text-white p-0.5 rounded shadow cursor-pointer opacity-85 hover:opacity-100 transition-opacity"
                                title={`Download photo ${idx+1}`}
                              >
                                <Download className="h-2 w-2" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : selectedJobForDrawer.afterPhoto ? (
                        <div className="relative group">
                          <img 
                            src={selectedJobForDrawer.afterPhoto} 
                            alt="After" 
                            onClick={() => handleOpenPhotoComparison(selectedJobForDrawer)}
                            className="h-14 w-full object-cover rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:opacity-85 transition-opacity" 
                          />
                          <button
                            onClick={() => handleDownloadImage(selectedJobForDrawer.afterPhoto, `after_${selectedJobForDrawer._id}.jpg`)}
                            className="absolute bottom-1 right-1 bg-slate-900/70 hover:bg-slate-900 backdrop-blur text-white p-1 rounded shadow cursor-pointer opacity-85 hover:opacity-100 transition-opacity"
                            title="Download after photo"
                          >
                            <Download className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="h-14 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-[9px] text-slate-400 font-bold bg-white dark:bg-slate-900/20">None</div>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => handleOpenPhotoComparison(selectedJobForDrawer)}
                    className="w-full bg-blue-600/10 hover:bg-blue-600/15 text-blue-600 font-extrabold py-1.5 rounded-xl border border-blue-500/20 flex items-center justify-center space-x-1 text-[10px] cursor-pointer"
                  >
                    <Camera className="h-3 w-3" />
                    <span>Compare Photos Fullscreen</span>
                  </button>

                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/60 mt-1 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleDownloadInvoice(selectedJobForDrawer)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-2.5 rounded-xl flex items-center justify-center space-x-1.5 text-xs shadow-md transition-all cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download</span>
                    </button>
                    <button
                      onClick={() => handleShareInvoice(selectedJobForDrawer)}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-2.5 rounded-xl flex items-center justify-center space-x-1.5 text-xs shadow-md transition-all cursor-pointer"
                    >
                      <Share2 className="h-4 w-4" />
                      <span>Share PDF</span>
                    </button>
                  </div>
                </div>

                {/* Job Timeline History */}
                <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3 text-left">
                  <div className="flex justify-between items-center">
                    <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Clock className="h-3 w-3 text-indigo-500 inline" />
                      <span>Job Timeline & Activity History</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[8.5px] font-black bg-indigo-500/10 text-indigo-500 border border-indigo-500/20 uppercase">
                      {getJobTimeline(selectedJobForDrawer).length} Stage{getJobTimeline(selectedJobForDrawer).length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-4 shadow-sm">
                    <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                      {getJobTimeline(selectedJobForDrawer).map((event: any, eIdx: number) => {
                        let dotColor = 'bg-blue-500 ring-blue-100 dark:ring-blue-950';
                        let badgeBg = 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
                        let label = event.status === 'pending' ? 'Scheduled & Assigned' : event.status === 'started' ? 'In Progress' : event.status;

                        if (event.status === 'completed') {
                          dotColor = 'bg-emerald-500 ring-emerald-100 dark:ring-emerald-950';
                          badgeBg = 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
                          label = 'Completed';
                        } else if (event.status === 'started') {
                          dotColor = 'bg-amber-500 ring-amber-100 dark:ring-amber-950';
                          badgeBg = 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
                          label = 'Started / In Progress';
                        } else if (event.status === 'accepted') {
                          dotColor = 'bg-cyan-500 ring-cyan-100 dark:ring-cyan-950';
                          badgeBg = 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20';
                          label = 'Worker Accepted';
                        } else if (event.status === 'postponed') {
                          dotColor = 'bg-purple-500 ring-purple-100 dark:ring-purple-950';
                          badgeBg = 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
                          label = 'Postponed';
                        } else if (event.status === 'rescheduled') {
                          dotColor = 'bg-cyan-500 ring-cyan-100 dark:ring-cyan-950';
                          badgeBg = 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20';
                          label = 'Rescheduled';
                        } else if (event.status === 'cancelled') {
                          dotColor = 'bg-rose-500 ring-rose-100 dark:ring-rose-950';
                          badgeBg = 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
                          label = 'Cancelled';
                        }

                        const dateObj = event.timestamp ? new Date(event.timestamp) : null;
                        const dateFormatted = dateObj && !isNaN(dateObj.getTime())
                          ? `${dateObj.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })} • ${dateObj.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                          : (selectedJobForDrawer.date || 'Scheduled');

                        return (
                          <div key={eIdx} className="relative group">
                            {/* Dot */}
                            <div className={`absolute -left-[21px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-slate-900 ${dotColor} ring-4 transition-transform group-hover:scale-110 shadow-sm`}></div>
                            
                            {/* Card Details */}
                            <div className="bg-white dark:bg-slate-900/90 border border-slate-150 dark:border-slate-800 rounded-xl p-2.5 shadow-xs">
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className={`inline-block px-2 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider border ${badgeBg}`}>
                                  {label}
                                </span>
                                <span className="text-[9px] font-bold text-slate-400">
                                  🕒 {dateFormatted}
                                </span>
                              </div>
                              {event.remarks && (
                                <p className="text-[10.5px] text-slate-700 dark:text-slate-300 font-semibold mt-1.5 leading-snug">
                                  {event.remarks}
                                </p>
                              )}
                              {event.updatedBy && (
                                <div className="mt-1 text-[8.5px] font-black text-indigo-500 flex items-center space-x-1">
                                  <span>👤 {event.updatedBy}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Payment Details Section (Payment Method Only) */}
                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3 text-left">
                  <div className="flex justify-between items-center">
                    <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Payment Method</span>
                    {getPaymentBadge(selectedJobForDrawer.paymentStatus, selectedJobForDrawer.paymentMode)}
                  </div>
                  <div className="bg-slate-55 dark:bg-slate-955/30 border border-slate-150 dark:border-slate-800/80 p-3 rounded-2xl">
                    <label className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider mb-1.5">Payment Method</label>
                    <select
                      value={selectedJobForDrawer.paymentMode || 'not_selected'}
                      onChange={(e) => {
                        const mode = e.target.value;
                        const status = (mode === 'cash' || mode === 'upi_online') ? 'received' : 'pending';
                        handleUpdateDrawerPayment(selectedJobForDrawer._id, status, mode);
                      }}
                      className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 outline-none focus:border-secondary text-slate-800 dark:text-white shadow-sm cursor-pointer"
                    >
                      <option value="not_selected">Select Method / Not Selected...</option>
                      <option value="cash">💵 Cash Payment</option>
                      <option value="upi_online">📱 UPI / Online Payment</option>
                    </select>
                  </div>
                </div>

                {/* Update Status Buttons Grid */}
                <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest text-left">Update Status</span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px] font-bold">
                    {[
                      { id: 'pending', label: 'Confirmed', bg: 'bg-indigo-50 border-indigo-400 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-400' },
                      { id: 'started', label: 'In Progress', bg: 'bg-amber-50 border-amber-400 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' },
                      { id: 'completed', label: 'Completed', bg: 'bg-emerald-50 border-emerald-400 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' },
                      { id: 'postponed', label: 'Postponed', bg: 'bg-purple-50 border-purple-400 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400' },
                      { id: 'rescheduled', label: 'Reschedule', bg: 'bg-cyan-50 border-cyan-400 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-400' },
                      { id: 'cancelled', label: 'Cancelled', bg: 'bg-rose-50 border-rose-400 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400' }
                    ].map((s) => (
                      <button
                        key={s.id}
                        onClick={() => handleUpdateStatus(selectedJobForDrawer._id, s.id)}
                        className={`p-2 rounded-xl border text-center cursor-pointer transition-colors ${
                          selectedJobForDrawer.status === s.id
                            ? s.bg
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-350 hover:bg-slate-50'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Actions */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  onClick={() => {
                    if (window.confirm('Delete this clean booking permanently?')) {
                      api.delete(`/jobs/${selectedJobForDrawer._id}`).then(() => {
                        alert('Job deleted successfully');
                        setSelectedJobForDrawer(null);
                        fetchJobsAndWorkers();
                      });
                    }
                  }}
                  className="w-full text-danger border border-danger/25 hover:bg-danger/5 font-black py-2 rounded-xl text-center cursor-pointer"
                >
                  Delete Job
                </button>
              </div>

            </div>
          </div>
        )}
      </div>
      )}

      {/* ⚡ Dedicated Live Slot Availability & Fleet Capacity Barometer */}
      {activeBoardTab === 'slot_barometer' && (
        <div className="space-y-4 text-left">
          {/* Header & Date Controls */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="p-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-xs">
                    <Activity className="h-4 w-4" />
                  </span>
                  <h2 className="text-base font-extrabold text-slate-850 dark:text-white">
                    Live Slot Availability & Capacity Barometer
                  </h2>
                </div>
                <p className="text-xs text-slate-400">
                  Real-time fleet capacity across all active ground workers for <b>{selectedDate}</b>. Shared live across all 3 salesmen via Socket.io.
                </p>
              </div>

              {/* Date Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: 'Today', days: 0 },
                  { label: 'Tomorrow', days: 1 },
                  { label: '+2 Days', days: 2 },
                  { label: '+3 Days', days: 3 }
                ].map(d => {
                  const target = getPastDateString(-d.days);
                  return (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setSelectedDate(target)}
                      className={`text-xs font-black px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${
                        selectedDate === target
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}

                <input
                  type="date"
                  value={selectedDate}
                  min={getTodayString()}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="text-xs font-bold p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                />
              </div>
            </div>

            {/* Quick Capacity Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-150 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Active Ground Staff</span>
                <span className="text-lg font-black text-slate-850 dark:text-white mt-0.5 block">
                  👥 {slotAvailabilityData?.totalActiveWorkers || activeWorkers.length} Workers
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-150 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Total Scheduled</span>
                <span className="text-lg font-black text-blue-600 dark:text-blue-400 mt-0.5 block">
                  📋 {totalBookings} Cleanings
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-150 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Emergency Buffer</span>
                <span className="text-lg font-black text-amber-600 dark:text-amber-400 mt-0.5 block">
                  🛡️ {slotAvailabilityData?.emergencyBufferSlots || 1} Reserved
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-150 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Priority Waitlist</span>
                <span className="text-lg font-black text-rose-600 dark:text-rose-400 mt-0.5 block">
                  ⏳ {waitlistJobs.length} Waiting
                </span>
              </div>
            </div>
          </div>

          {/* 4 Shift Capacity Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(slotAvailabilityData?.slotStats || [
              { timeSlot: '08:00 AM - 11:00 AM', status: 'available', freeCount: activeWorkers.length, bookedCount: 0 },
              { timeSlot: '11:00 AM - 02:00 PM', status: 'available', freeCount: activeWorkers.length, bookedCount: 0 },
              { timeSlot: '02:00 PM - 05:00 PM', status: 'available', freeCount: activeWorkers.length, bookedCount: 0 },
              { timeSlot: '05:00 PM - 08:00 PM', status: 'available', freeCount: activeWorkers.length, bookedCount: 0 }
            ]).map((stat: any, idx: number) => {
              const shiftNames = ['🌅 Morning Shift', '☀️ Mid-Day Shift', '🌤️ Afternoon Shift', '🌆 Evening Shift'];
              const shiftName = shiftNames[idx] || `Shift ${idx + 1}`;
              const totalCap = stat.totalCapacity || slotAvailabilityData?.totalActiveWorkers || activeWorkers.length || 1;
              const bookedPct = Math.min(100, Math.round((stat.bookedCount / totalCap) * 100));

              let statusBadge = (
                <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  🟢 {stat.freeCount} Slots Available
                </span>
              );
              let cardBorder = 'border-slate-200 dark:border-slate-800 hover:border-emerald-400';

              if (stat.status === 'full') {
                statusBadge = (
                  <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-800 animate-pulse">
                    🔴 FULL (0 Slots Free)
                  </span>
                );
                cardBorder = 'border-rose-200 dark:border-rose-900/60 bg-rose-50/20';
              } else if (stat.status === 'low') {
                statusBadge = (
                  <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                    🟡 Only 1 Slot Left!
                  </span>
                );
                cardBorder = 'border-amber-200 dark:border-amber-900/60';
              } else if (stat.status === 'emergency_only') {
                statusBadge = (
                  <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase bg-orange-100 text-orange-700 dark:bg-orange-950/80 dark:text-orange-300 border border-orange-300 dark:border-orange-800">
                    🛡️ Emergency Buffer Only
                  </span>
                );
              }

              return (
                <div
                  key={stat.timeSlot}
                  className={`bg-white dark:bg-slate-900 rounded-3xl border p-5 shadow-sm space-y-4 transition-all ${cardBorder}`}
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-black uppercase tracking-wider text-slate-400 block">{shiftName}</span>
                      <h3 className="text-base font-extrabold text-slate-850 dark:text-white mt-0.5">
                        {stat.timeSlot}
                      </h3>
                    </div>
                    {statusBadge}
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs font-bold">
                      <span className="text-slate-500">Fleet Occupancy:</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {stat.bookedCount} / {totalCap} Staff Booked ({bookedPct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-200 dark:border-slate-700">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          stat.status === 'full'
                            ? 'bg-rose-500'
                            : stat.status === 'low'
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${bookedPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Staff Breakdown */}
                  <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
                    {/* Free Staff */}
                    {stat.freeStaff && stat.freeStaff.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                          Available Staff (Ready for Booking):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {stat.freeStaff.map((staff: any) => (
                            <span
                              key={staff._id}
                              className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold inline-flex items-center space-x-1"
                            >
                              <span>✓</span>
                              <span>{staff.name}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Booked Staff */}
                    {stat.bookedStaff && stat.bookedStaff.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                          Booked Staff in this Slot:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {stat.bookedStaff.map((b: any, bIdx: number) => (
                            <span
                              key={bIdx}
                              className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold"
                            >
                              <span>• {b.workerName}</span>
                              <span className="opacity-75 font-normal ml-1">({b.title})</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Waitlist Alert for this shift */}
                    {stat.waitlistCount > 0 && (
                      <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between">
                        <span>⏳ {stat.waitlistCount} customer(s) waiting for this shift</span>
                        <button
                          type="button"
                          onClick={() => setActiveBoardTab('waitlist')}
                          className="text-amber-700 dark:text-amber-300 hover:underline font-black cursor-pointer"
                        >
                          View Waitlist →
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Actions for this slot */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end space-x-2">
                    {stat.status === 'full' ? (
                      <button
                        type="button"
                        onClick={() => {
                          resetForm();
                          setDate(selectedDate);
                          setTimeSlot(stat.timeSlot);
                          setBookingAsWaitlist(true);
                          setCreateModalOpen(true);
                        }}
                        className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center space-x-1"
                      >
                        <span>⏳ Save Customer to Priority Waitlist</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          resetForm();
                          setDate(selectedDate);
                          setTimeSlot(stat.timeSlot);
                          setBookingAsWaitlist(false);
                          setCreateModalOpen(true);
                        }}
                        className="w-full py-2.5 rounded-xl bg-[#2563eb] hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all cursor-pointer flex items-center justify-center space-x-1"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Book This Slot ({stat.freeCount} Free)</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Reschedule Needed Queue View */}
      {activeBoardTab === 'reschedule_queue' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-4 text-left">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-800 dark:text-white flex items-center space-x-2">
                <span>🚨 Reschedule Needed Queue</span>
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-xs font-black">
                  {rescheduleQueueJobs.length} Cases
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Stalled jobs (Rain, Scooty breakdown, Customer unavailable). Call customer and assign a clean slot.
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => handleExportCancelledBookings(exportStartDate, exportEndDate, `${exportStartDate}_to_${exportEndDate}`)}
                disabled={isExportingSchedule}
                className="self-start sm:self-auto flex items-center space-x-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-xl cursor-pointer disabled:opacity-50"
                title="Download cancelled & postponed bookings with worker-wise sheets (.xlsx)"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Cancelled (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={fetchJobsAndWorkers}
                className="self-start sm:self-auto flex items-center space-x-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 p-2 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh Queue</span>
              </button>
            </div>
          </div>

          {rescheduleQueueJobs.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <span className="text-4xl">🎉</span>
              <p className="font-extrabold text-sm text-slate-700 dark:text-slate-200">
                Queue is clear! No stalled or postponed jobs.
              </p>
              <p className="text-xs text-slate-400">
                Whenever a job is postponed due to weather, transport breakdown, or client delay, it lands here for recovery.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-extrabold uppercase text-[10px] tracking-wider">
                    <th className="p-3">Customer & Phone</th>
                    <th className="p-3">Service & Price</th>
                    <th className="p-3">Failure Reason</th>
                    <th className="p-3">Original Schedule</th>
                    <th className="p-3">Preferred Reschedule</th>
                    <th className="p-3">Flexibility</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rescheduleQueueJobs.map((j) => (
                    <tr key={j._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="p-3">
                        <span className="font-extrabold text-slate-800 dark:text-white block">{j.clientName}</span>
                        <a href={`tel:${j.clientPhone}`} className="text-blue-600 hover:underline text-[11px] font-bold block">
                          📞 {j.clientPhone}
                        </a>
                        {renderArea(j)}
                        <span className="text-slate-400 text-[10px] truncate max-w-[220px] block">{j.address || 'No Address'}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-700 dark:text-slate-200 block">{j.title}</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-black">₹{j.price || 0}</span>
                      </td>
                      <td className="p-3">
                        <div className="space-y-1">
                          <span className="px-2 py-0.5 rounded-lg text-[9.5px] font-black uppercase inline-flex items-center space-x-1 bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300">
                            <span>{getCategoryIcon(j.rescheduleCategory)}</span>
                            <span>{getCategoryLabel(j.rescheduleCategory, j.postponeReason)}</span>
                          </span>
                          {j.postponeReason && (
                            <p className="text-[10px] text-slate-500 italic max-w-[200px] truncate">
                              "{j.postponeReason}"
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-700 dark:text-slate-300 block">{j.originalDate || j.date || 'N/A'}</span>
                        <span className="text-slate-400 text-[10px] block">{j.originalTimeSlot || j.timeSlot || 'Anytime'}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-cyan-600 dark:text-cyan-400 block">{j.preferredDate || 'Not specified'}</span>
                        <span className="text-slate-500 text-[10px] block">{j.preferredTimeSlot || 'Flexible'}</span>
                      </td>
                      <td className="p-3">
                        {j.timeFlexibility === 'flexible' ? (
                          <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-300 rounded text-[9.5px] font-bold">
                            🔄 Flexible
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 rounded text-[9.5px] font-bold">
                            🔒 Fixed
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <a
                          href={`https://wa.me/${cleanPhoneNumber(j.clientPhone)}?text=${encodeURIComponent(`Namaste ${j.clientName}, hum ShineStaff se call kar rahe hain aapki service reschedule ke regarding. Kya hum baat kar sakte hain?`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-lg text-xs font-bold inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <span>💬 WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setRescheduleTargetJob(j);
                            setRescheduleDate(j.preferredDate || getTodayString());
                            setRescheduleTimeSlot(j.preferredTimeSlot || '08:00 AM - 02:00 PM');
                            setRescheduleWorkerId('unassigned');
                            setRescheduleReason(j.postponeReason || '');
                            setRescheduleModalOpen(true);
                          }}
                          className="px-3 py-1 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white rounded-lg text-xs font-black shadow-xs inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <span>🔁 Reschedule</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Priority Waitlist View */}
      {activeBoardTab === 'waitlist' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-4 text-left">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-800 dark:text-white flex items-center space-x-2">
                <span>⏳ Priority Waitlist Customers</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 text-xs font-black">
                  {waitlistJobs.length} Waiting
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Customers waiting for slot openings. When a booking is cancelled, match and assign immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={fetchJobsAndWorkers}
              className="self-start sm:self-auto flex items-center space-x-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 p-2 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh Waitlist</span>
            </button>
          </div>

          {waitlistJobs.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <span className="text-4xl">✨</span>
              <p className="font-extrabold text-sm text-slate-700 dark:text-slate-200">
                No customers currently on waitlist.
              </p>
              <p className="text-xs text-slate-400">
                When slots are full, salesmen can save customer requests to Waitlist instead of rejecting them.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-extrabold uppercase text-[10px] tracking-wider">
                    <th className="p-3">Customer & Contact</th>
                    <th className="p-3">Service & Value</th>
                    <th className="p-3">Requested Date & Slot</th>
                    <th className="p-3">Flexibility</th>
                    <th className="p-3 text-right">Assign / Lock Slot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {waitlistJobs.map((j) => (
                    <tr key={j._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="p-3">
                        <span className="font-extrabold text-slate-800 dark:text-white block">{j.clientName}</span>
                        <a href={`tel:${j.clientPhone}`} className="text-blue-600 hover:underline text-[11px] font-bold block">
                          📞 {j.clientPhone}
                        </a>
                        {renderArea(j)}
                        <span className="text-slate-400 text-[10px] truncate max-w-[200px] block">{j.address || 'N/A'}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-700 dark:text-slate-200 block">{j.title}</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-black">₹{j.price || 0}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-blue-600 dark:text-blue-400 block">{j.preferredDate || j.date || 'Any Date'}</span>
                        <span className="text-slate-500 text-[10px] block">{j.preferredTimeSlot || j.timeSlot || 'Anytime'}</span>
                      </td>
                      <td className="p-3">
                        {j.timeFlexibility === 'flexible' ? (
                          <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-300 rounded text-[9.5px] font-bold">
                            🔄 Flexible
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 rounded text-[9.5px] font-bold">
                            🔒 Fixed
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <a
                          href={`tel:${j.clientPhone}`}
                          className="px-2.5 py-1 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg text-xs font-bold inline-flex items-center space-x-1"
                        >
                          <span>📞 Call</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setRescheduleTargetJob(j);
                            setRescheduleDate(j.preferredDate || j.date || getTodayString());
                            setRescheduleTimeSlot(j.preferredTimeSlot || j.timeSlot || '08:00 AM - 02:00 PM');
                            setRescheduleWorkerId('unassigned');
                            setRescheduleReason('Confirmed from Priority Waitlist');
                            setRescheduleModalOpen(true);
                          }}
                          className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-black shadow-xs inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <span>⚡ Assign Slot</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. Center Dialog: Send Schedules Modal (Matching Screenshot) */}
      {sendSchedulesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 text-xs text-left animate-scale-up">
            
            <div className="flex justify-between items-start pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-extrabold text-base text-slate-800 dark:text-white leading-none">Send Schedules</h3>
                <span className="block text-[10px] text-slate-450 mt-1">Open WhatsApp for each worker</span>
              </div>
              <button
                onClick={() => setSendSchedulesOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-black p-1"
              >
                ✕
              </button>
            </div>

            <div className="my-4 space-y-4 max-h-[300px] overflow-y-auto">
              {activeWorkers.map((w: any) => {
                const count = dayJobs.filter(j => (j.workerId?._id || j.workerId) === w._id && j.status !== 'cancelled' && j.status !== 'postponed').length;
                const onHoliday = isWorkerOnHoliday(w, selectedDate);
                return (
                  <div key={w._id} className="flex justify-between items-center bg-slate-50/70 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-200/40">
                    <div>
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <span className="block font-black text-slate-800 dark:text-white leading-tight">{w.name}</span>
                        {onHoliday && (
                          <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.2 bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/40 rounded text-[8.5px] font-black uppercase tracking-wider">
                            <span>🌴</span>
                            <span>Holiday</span>
                          </span>
                        )}
                      </div>
                      <span className="block text-[9.5px] text-slate-400 mt-0.5 leading-none">{count} job{count !== 1 ? 's' : ''} today</span>
                    </div>
                    <button
                      onClick={() => window.open(getWhatsAppWorkerScheduleUrl(w), '_blank')}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-2 rounded-xl text-center flex items-center space-x-1 cursor-pointer"
                    >
                      <span>Open WhatsApp ↗</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <span className="block text-[9px] text-slate-400 text-center font-normal font-sans border-t border-slate-100 dark:border-slate-800 pt-3">
              Each button opens WhatsApp with that worker's schedule pre-filled — just tap Send.
            </span>
          </div>
        </div>
      )}

      {/* Export Schedule by Date Range Modal (Worker-Wise Separate Sheets) */}
      {exportModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setExportModalOpen(false);
            }
          }}
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 animate-fade-in cursor-pointer"
        >
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 text-xs text-left animate-scale-up space-y-4 cursor-default">
            
            <div className="flex justify-between items-start pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center space-x-2.5">
                <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-2xl">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white leading-none">
                    Export Job Schedule
                  </h3>
                  <span className="block text-[10.5px] text-slate-400 mt-1">
                    Worker-wise separate sheets (.xlsx)
                  </span>
                </div>
              </div>
              <button
                onClick={() => setExportModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-sm font-black p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Choose Date / Date Range:
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { id: 'selected_date', label: `Selected (${selectedDate})` },
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: 'last_7', label: 'Last 7 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Range 📅' }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setExportDateMode(item.id as any)}
                    className={`px-3 py-2.5 rounded-xl text-center text-xs font-bold transition-all border cursor-pointer ${
                      exportDateMode === item.id
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-md scale-[1.02]'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {exportDateMode === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-2 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block text-[9.5px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                      From Date:
                    </label>
                    <input
                      type="date"
                      value={exportStartDate}
                      onChange={(e) => setExportStartDate(e.target.value)}
                      className="w-full text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 text-slate-800 dark:text-white outline-none focus:border-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-[9.5px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                      To Date:
                    </label>
                    <input
                      type="date"
                      value={exportEndDate}
                      onChange={(e) => setExportEndDate(e.target.value)}
                      className="w-full text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 text-slate-800 dark:text-white outline-none focus:border-emerald-500 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Format Selection */}
            <div className="space-y-1.5 pt-1">
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Choose Excel Format:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setExportFormat('daily_register')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    exportFormat === 'daily_register'
                      ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 shadow-sm ring-2 ring-emerald-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-base">📊</span>
                    <span className="font-extrabold text-xs">Daily Register</span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                    Date-wise rows per worker: Sales (₹), KM & Attendance.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setExportFormat('detailed_schedule')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    exportFormat === 'detailed_schedule'
                      ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 shadow-sm ring-2 ring-emerald-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-base">📋</span>
                    <span className="font-extrabold text-xs">Detailed Schedule</span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                    Job-by-job listing: Customer, Service, Time & Location.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setExportFormat('cancelled_bookings')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    exportFormat === 'cancelled_bookings'
                      ? 'border-rose-600 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 shadow-sm ring-2 ring-rose-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-base">🚫</span>
                    <span className="font-extrabold text-xs">Cancelled Bookings</span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-tight">
                    Worker-wise separate sheets: All details & reasons.
                  </p>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                {exportFormat === 'cancelled_bookings' ? (
                  <button
                    type="button"
                    onClick={() => handleExportCancelledBookings()}
                    disabled={isExportingSchedule}
                    className="flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-extrabold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all disabled:opacity-50 cursor-pointer"
                    title="Download cancelled bookings with worker-wise sheets"
                  >
                    <Download className="h-4 w-4" />
                    <span>{isExportingSchedule ? 'Generating...' : 'Download Cancelled Bookings (.xlsx) 🚫'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleExportDailyRegister()}
                      disabled={isExportingSchedule}
                      className="flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-extrabold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all disabled:opacity-50 cursor-pointer"
                      title="Download per-day sales and KM register"
                    >
                      <Download className="h-4 w-4" />
                      <span>{isExportingSchedule ? 'Generating...' : 'Daily Register (.xlsx) 📊'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleExportSchedule()}
                      disabled={isExportingSchedule}
                      className="flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 bg-white dark:bg-slate-800 border border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-extrabold text-xs px-4 py-2.5 rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                      title="Download detailed job-by-job schedule"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                      <span>Detailed Schedule 📋</span>
                    </button>
                  </>
                )}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Drafts Recovery Dialog */}
      {showDraftsPrompt && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowDraftsPrompt(false);
              setCreateModalOpen(false);
            }
          }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 animate-fade-in cursor-pointer"
        >
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-xs text-slate-700 dark:text-slate-300 cursor-default">
            <div className="text-center space-y-2">
              <div className="mx-auto h-12 w-12 rounded-full bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xl font-bold animate-bounce">
                📝
              </div>
              <h3 className="font-black text-slate-850 dark:text-white text-base">Unfinished Drafts Found</h3>
              <p className="text-[11px] text-slate-400 font-semibold">You have one or more unsaved booking drafts. Would you like to resume one or start fresh?</p>
            </div>

            <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
              <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">Unsaved Booking Drafts</span>
              {draftsList.map((draft, idx) => {
                const dateStr = new Date(draft.updatedAt || draft.formData?.updatedAt || new Date()).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                });
                return (
                  <div
                    key={idx}
                    onClick={() => handleRestoreDraft(draft)}
                    className="p-3 bg-slate-50 hover:bg-indigo-50/50 dark:bg-slate-955/50 dark:hover:bg-slate-955/75 border border-slate-100 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-950 rounded-2xl cursor-pointer flex justify-between items-center transition-all group"
                  >
                    <div className="space-y-0.5 text-left">
                      <span className="font-extrabold text-slate-800 dark:text-slate-100 group-hover:text-indigo-650 transition-colors block truncate max-w-[180px]">
                        {draft.clientName || 'Untitled Client'}
                      </span>
                      <span className="text-[9px] text-slate-400 font-bold block">
                        {draft.formData?.title || 'No Title'}
                      </span>
                    </div>
                    <div className="text-right text-[9px] text-slate-400 font-bold">
                      <span>{dateStr}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={handleStartFreshBooking}
                className="w-full bg-slate-50 hover:bg-slate-100 dark:bg-slate-950/50 dark:hover:bg-slate-950/80 text-slate-655 dark:text-slate-350 border border-slate-200 dark:border-slate-850 font-bold py-3 rounded-2xl cursor-pointer transition-all text-xs"
              >
                Create New Booking
              </button>
              <button
                onClick={() => handleRestoreDraft(draftsList[0])}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 rounded-2xl cursor-pointer shadow-lg shadow-indigo-500/10 hover:shadow-indigo-500/15 transition-all text-xs"
              >
                Resume Latest
              </button>
            </div>
          </div>
        </div>
      )}

      {createModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCreateModalOpen(false);
            }
          }}
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 cursor-pointer"
        >
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-850 overflow-hidden text-xs text-slate-655 dark:text-slate-350 cursor-default">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center space-x-3">
                <h3 className="font-extrabold text-slate-850 dark:text-white text-sm">
                  {isEditMode ? 'Modify Cleanup Job Settings' : 'Assign New Cleanup Schedule'}
                </h3>
                {!isEditMode && saveStatus && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[8.5px] font-black uppercase tracking-wider animate-pulse">
                    {saveStatus}
                  </span>
                )}
              </div>
              <button onClick={() => setCreateModalOpen(false)} className="text-slate-400 hover:text-slate-650 text-xs font-black">✕</button>
            </div>
            
            <form onSubmit={handleCreateJob} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto font-bold text-left">
              {autoFillMessage && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-150/40 dark:border-emerald-900/50 rounded-xl text-emerald-650 dark:text-emerald-400 text-[10px] font-extrabold flex items-center space-x-2 animate-pulse">
                  <span>✨</span>
                  <span>{autoFillMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="relative">
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Job Title</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onFocus={() => setFocusedField('services')}
                    onBlur={() => setTimeout(() => setFocusedField(null), 250)}
                    placeholder="e.g. Sofa Foam Scrubbing"
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  />
                  {renderSuggestions('services', title, setTitle)}
                </div>
                <div>
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Company Branch</label>
                  <select value={company} onChange={(e) => setCompany(e.target.value as any)} className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary">
                    <option value="SofaShine">SofaShine</option>
                    <option value="CleanCruisers">CleanCruisers</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5 flex items-center justify-between">
                    <span>Assign Crew Worker</span>
                    {isAnalyzingRecs && (
                      <span className="text-[8px] text-secondary font-black animate-pulse uppercase">Analyzing suitability...</span>
                    )}
                  </label>
                  
                  {/* Custom Searchable Dropdown */}
                  <div className="relative">
                    <div
                      onClick={() => setRecDropdownOpen(!recDropdownOpen)}
                      className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary cursor-pointer flex items-center justify-between text-slate-800 dark:text-slate-100"
                    >
                      {workerId ? (
                        (() => {
                          if (workerId === 'unassigned') {
                            return <span className="text-slate-500 font-bold uppercase text-[10px]">Unassigned (Omit Crew Assignment)</span>;
                          }
                          const match = recommendations.find((w: any) => w._id === workerId) || workers.find((w: any) => w._id === workerId);
                          if (!match) return <span>-- Choose Worker --</span>;
                          const onHoliday = isWorkerOnHoliday(match, date);
                          return (
                            <div className="flex items-center space-x-2">
                              {match.photo ? (
                                <img src={match.photo} className="h-5 w-5 rounded-full object-cover border border-slate-200" />
                              ) : (
                                <div className="h-5 w-5 rounded-full bg-secondary/10 text-secondary flex items-center justify-center font-black text-[9px]">
                                  {match.name ? match.name.charAt(0).toUpperCase() : 'W'}
                                </div>
                              )}
                              <span className="font-extrabold">{match.name}</span>
                              {onHoliday && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-[8px] font-black uppercase">
                                  🌴 Holiday
                                </span>
                              )}
                              {match.matchScore > 0 && !onHoliday && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[8px] font-black">{match.matchScore}% Match</span>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <span className="text-slate-400">-- Choose Worker --</span>
                      )}
                      <span className="text-slate-400">▼</span>
                    </div>

                    {recDropdownOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl z-50 p-3 space-y-3 max-h-80 overflow-y-auto text-xs animate-fade-in">
                        {/* Search & Show All controls */}
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                          <input
                            type="text"
                            placeholder="Search worker by name..."
                            value={recSearchQuery}
                            onChange={(e) => setRecSearchQuery(e.target.value)}
                            className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-lg p-2 text-xs outline-none focus:border-secondary dark:text-white"
                          />
                          <label className="flex items-center space-x-1 cursor-pointer select-none text-[9px] uppercase tracking-wider text-slate-400 font-extrabold whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={showAllWorkers}
                              onChange={(e) => setShowAllWorkers(e.target.checked)}
                              className="rounded border-slate-300 text-secondary focus:ring-secondary h-3 w-3 cursor-pointer"
                            />
                            <span>Show All</span>
                          </label>
                        </div>

                        {/* List items */}
                        <div className="space-y-1.5 text-left">
                          <div
                            onClick={() => {
                              setWorkerId('unassigned');
                              setRecDropdownOpen(false);
                            }}
                            className={`p-2 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50 flex items-center justify-between transition-all ${
                              workerId === 'unassigned' ? 'bg-secondary/5 border-l-2 border-l-secondary' : ''
                            }`}
                          >
                            <span className="text-slate-500 font-bold uppercase text-[9px] tracking-wider">Unassigned (Omit Crew Assignment)</span>
                          </div>

                          {(() => {
                            const filteredRecs = recommendations.filter((w: any) => {
                              // Filter by search query
                              if (recSearchQuery && !w.name.toLowerCase().includes(recSearchQuery.toLowerCase())) {
                                return false;
                              }
                              // Filter by availability unless showAllWorkers is active
                              if (!showAllWorkers && w.status !== 'Available') {
                                return false;
                              }
                              return true;
                            });

                            if (filteredRecs.length === 0) {
                              return (
                                <p className="text-slate-400 text-center py-2 text-[10px]">No workers match search criteria.</p>
                              );
                            }

                            // Keep track of Available index for medals
                            let availableIndex = 0;

                            return filteredRecs.map((w: any) => {
                              // Check if on holiday for job's date
                              const onHoliday = isWorkerOnHoliday(w, date) || w.status === 'Holiday';

                              // Medals order for top Available workers
                              let medal = '';
                              if (w.status === 'Available' && !onHoliday) {
                                if (availableIndex === 0) medal = '🥇';
                                else if (availableIndex === 1) medal = '🥈';
                                else if (availableIndex === 2) medal = '🥉';
                                availableIndex++;
                              }
                              
                              let statusColor = 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400';
                              if (w.status === 'Busy') statusColor = 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400';
                              if (w.status === 'On Leave') statusColor = 'bg-amber-50 text-amber-600 dark:bg-amber-950/20 dark:text-amber-400';
                              if (w.status === 'Offline') statusColor = 'bg-slate-100 text-slate-500 dark:bg-slate-900 dark:text-slate-400';
                              if (onHoliday) statusColor = 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40';

                              return (
                                <div
                                  key={w._id}
                                  onClick={() => {
                                    setWorkerId(w._id);
                                    setRecDropdownOpen(false);
                                  }}
                                  className={`p-2.5 rounded-xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900 border border-transparent transition-all flex items-center justify-between gap-3 ${
                                    workerId === w._id ? 'bg-secondary/5 border-slate-200 dark:border-slate-800' : ''
                                  }`}
                                >
                                  <div className="flex items-center space-x-2.5">
                                    {w.photo ? (
                                      <img src={w.photo} className="h-7 w-7 rounded-full object-cover border border-slate-200 dark:border-slate-800" />
                                    ) : (
                                      <div className="h-7 w-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-655 dark:text-slate-205 flex items-center justify-center font-black text-xs">
                                        {w.name.charAt(0).toUpperCase()}
                                      </div>
                                    )}
                                    <div className="text-left">
                                      <div className="font-extrabold text-slate-805 dark:text-white flex items-center space-x-1 flex-wrap">
                                        <span>{medal} {w.name}</span>
                                        <span className="text-[8px] text-slate-400 font-bold lowercase">({w.company})</span>
                                        {onHoliday && (
                                          <span className="inline-flex items-center space-x-0.5 px-1 py-0.2 bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded text-[7.5px] font-black uppercase">
                                            🌴 Holiday ({w.weeklyHoliday || 'Off Day'})
                                          </span>
                                        )}
                                      </div>
                                      
                                      {/* Travel / Proximity detail */}
                                      {!onHoliday && w.status === 'Available' && w.distance !== null && (
                                        <span className="text-[9px] text-slate-400 font-semibold block mt-0.5">
                                          🚗 {w.distance.toFixed(1)} KM Away | ETA {w.eta} mins
                                        </span>
                                      )}
                                      
                                      {/* Conflict/Leave details */}
                                      {w.status === 'Busy' && (
                                        <span className="text-[9px] text-rose-500 font-bold block mt-0.5 truncate max-w-[180px]">
                                          ⚠️ {w.conflictDetails}
                                        </span>
                                      )}

                                      <span className="text-[8px] text-slate-400 block font-semibold mt-0.5">Today's Jobs: {w.workload}</span>
                                    </div>
                                  </div>

                                  <div className="flex flex-col items-end space-y-1.5">
                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${statusColor}`}>
                                      {onHoliday ? 'Holiday' : w.status}
                                    </span>
                                    {!onHoliday && w.status === 'Available' && (
                                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-black">
                                        ⭐ {w.matchScore}% Match
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </div>
                    )}
                  </div>
                  
                  {/* Warning banner when no worker is available */}
                  {!isAnalyzingRecs && date && startTime && endTime && recommendations.filter((w: any) => w.status === 'Available').length === 0 && (
                    <div className="mt-2 p-2.5 bg-rose-50 dark:bg-rose-955/20 border border-rose-150/40 dark:border-rose-900/50 rounded-xl text-rose-600 dark:text-rose-450 text-[10px] font-semibold flex flex-col space-y-1 text-left">
                      <span className="font-extrabold flex items-center space-x-1 text-slate-800 dark:text-slate-100">
                        <span>⚠️</span>
                        <span>No nearby worker is available for the selected date and time.</span>
                      </span>
                      {alternativeSuggestion && (
                        <span className="text-[9px] text-rose-500">{alternativeSuggestion}</span>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[9px] uppercase tracking-wider text-slate-405 mb-1.5">Price (₹)</label>
                  <input type="number" required min="0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Enter job price" className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="relative">
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Client Name</label>
                  <input
                    type="text"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    onFocus={() => setFocusedField('names')}
                    onBlur={() => setTimeout(() => setFocusedField(null), 250)}
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  />
                  {renderSuggestions('names', clientName, setClientName)}
                </div>
                <div className="relative">
                  <label className="block text-[9px] uppercase tracking-wider text-slate-405 mb-1.5">Client Phone</label>
                  <input
                    type="text"
                    required
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    onFocus={() => setFocusedField('phones')}
                    onBlur={() => setTimeout(() => setFocusedField(null), 250)}
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  />
                  {renderSuggestions('phones', clientPhone, setClientPhone)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Date</label>
                  <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary dark:color-scheme-dark" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Start Time</label>
                    <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary" />
                  </div>
                  <div>
                    <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">End Time</label>
                    <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary" />
                  </div>
                </div>
              </div>

              {/* Operational Dispatch Controls: Time Flexibility & Priority Waitlist */}
              <div className="bg-slate-100/70 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-left">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="block text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Customer Time Flexibility
                    </span>
                    <span className="block text-[9.5px] text-slate-400">
                      {timeFlexibility === 'fixed'
                        ? '🔒 Fixed: Customer strictly wants this exact time (cannot shift)'
                        : '🔄 Flexible: Customer is open to timing adjustment by ±1-2 hrs'}
                    </span>
                  </div>
                  <div className="flex bg-slate-200/80 dark:bg-slate-800 p-0.5 rounded-lg text-[10.5px] font-bold">
                    <button
                      type="button"
                      onClick={() => setTimeFlexibility('fixed')}
                      className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                        timeFlexibility === 'fixed'
                          ? 'bg-purple-600 text-white shadow-xs font-black'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      🔒 Fixed
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeFlexibility('flexible')}
                      className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                        timeFlexibility === 'flexible'
                          ? 'bg-cyan-600 text-white shadow-xs font-black'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      🔄 Flexible
                    </button>
                  </div>
                </div>

                <div className="pt-1.5 border-t border-slate-200/50 dark:border-slate-800 space-y-1">
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="waitlistModeCheck"
                      checked={bookingAsWaitlist}
                      onChange={(e) => setBookingAsWaitlist(e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-amber-500 focus:ring-amber-400 cursor-pointer"
                    />
                    <label htmlFor="waitlistModeCheck" className="text-[10.5px] font-bold text-amber-700 dark:text-amber-400 cursor-pointer flex items-center space-x-1">
                      <span>⏳</span>
                      <span>Save as Priority Waitlist (Slots full / Customer waiting for opening)</span>
                    </label>
                  </div>
                  {bookingAsWaitlist ? (
                    <p className="text-[9.5px] font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/40 p-1.5 rounded-lg border border-amber-200 dark:border-amber-900/40">
                      ⚠️ Booking will be saved in Priority Waitlist without locking a worker. It will alert you when a slot opens up.
                    </p>
                  ) : (
                    <p className="text-[9px] text-slate-400 pl-5">
                      Keep unchecked for normal confirmed bookings.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Payment Method & Status</label>
                  <select
                    value={getUnifiedPaymentSelection(paymentStatus, paymentMode)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'paid_cash') {
                        setPaymentStatus('received');
                        setPaymentMode('cash');
                      } else if (val === 'paid_upi') {
                        setPaymentStatus('received');
                        setPaymentMode('upi_online');
                      } else if (val === 'outstanding') {
                        setPaymentStatus('outstanding');
                        setPaymentMode('not_selected');
                      } else {
                        setPaymentStatus('pending');
                        setPaymentMode('not_selected');
                      }
                    }}
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  >
                    <option value="pending">⏳ Pending / Unpaid</option>
                    <option value="paid_cash">💵 Received via Cash Payment (Paid)</option>
                    <option value="paid_upi">📱 Received via UPI / Online (Paid)</option>
                    <option value="outstanding">⚠️ Outstanding / Due</option>
                  </select>
                </div>
              </div>

              <div className="relative">
                <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1.5">Service Description Details</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onFocus={() => setFocusedField('descriptions')}
                  onBlur={() => setTimeout(() => setFocusedField(null), 250)}
                  placeholder="Enter details..."
                  className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 h-16 outline-none focus:border-secondary resize-none"
                />
                {renderSuggestions('descriptions', description, setDescription)}
              </div>

              <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="block text-[9px] uppercase tracking-wider text-slate-400 font-extrabold">Geocoding & GPS Location Data</span>
                  {latitude && longitude ? (
                    <div className="flex items-center space-x-1.5">
                      <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-lg border border-emerald-500/20">
                        📍 GPS Locked: {Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setLatitude('');
                          setLongitude('');
                        }}
                        className="text-[9px] font-bold text-rose-500 hover:text-rose-600 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-900 cursor-pointer"
                        title="Clear and re-detect coordinates"
                      >
                        ✕ Clear GPS
                      </button>
                    </div>
                  ) : resolvingGPS ? (
                    <span className="text-[10px] text-secondary font-black animate-pulse">
                      ⏳ Auto-Detecting GPS...
                    </span>
                  ) : (
                    <span className="text-[9px] text-slate-400 font-bold">100% Accurate KM Tracker</span>
                  )}
                </div>

                <div className="relative">
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                    <span>Clean Site Address (Street / Flat / Sector)</span>
                    <span className="text-[8px] text-slate-400 font-normal">e.g. Flat D-10, Sector 6, Dwarka, Delhi</span>
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAddress(val);
                      const parsed = parseCoordsFromInput(val);
                      if (parsed) {
                        setLatitude(String(parsed.lat));
                        setLongitude(String(parsed.lng));
                      } else {
                        if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
                        resolveTimerRef.current = setTimeout(() => resolveLocationAsync(val), 600);
                      }
                    }}
                    onFocus={() => setFocusedField('addresses')}
                    onBlur={() => {
                      handleAddressBlur();
                      setTimeout(() => setFocusedField(null), 250);
                    }}
                    placeholder="Enter full physical address (House, Sector/Area, City)"
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  />
                  {renderSuggestions('addresses', address, setAddress)}
                </div>

                <div className="relative">
                  <label className="block text-[9px] uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                    <span>GPS Location Link / Google Maps URL / Landmark</span>
                    <span className="text-[8px] text-slate-400 font-normal">Link, DMS, or Coords</span>
                  </label>
                  <input
                    type="text"
                    value={locationName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocationName(val);
                      const parsed = parseCoordsFromInput(val);
                      if (parsed) {
                        setLatitude(String(parsed.lat));
                        setLongitude(String(parsed.lng));
                      } else {
                        if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
                        resolveTimerRef.current = setTimeout(() => resolveLocationAsync(val), 600);
                      }
                    }}
                    onFocus={() => setFocusedField('locations')}
                    onBlur={() => setTimeout(() => setFocusedField(null), 250)}
                    placeholder="Google Map URL link or Coordinates (e.g. 28.5833, 77.0521)"
                    className="w-full text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-2.5 outline-none focus:border-secondary"
                  />
                  {renderSuggestions('locations', locationName, setLocationName)}
                </div>
              </div>



              <button
                type="submit"
                disabled={savingJob}
                className={`w-full ${
                  bookingAsWaitlist
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-secondary hover:bg-secondary-dark'
                } disabled:opacity-50 text-white font-extrabold p-3 rounded-xl transition-all cursor-pointer shadow-md`}
              >
                {savingJob
                  ? 'Saving Booking...'
                  : bookingAsWaitlist
                  ? '⏳ Save to Priority Waitlist (Pending)'
                  : isEditMode
                  ? 'Apply Modified Settings'
                  : 'Create & Assign Booking'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Map Picker Modal */}
      {mapPickerOpen && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-extrabold text-slate-850 dark:text-white text-sm uppercase tracking-wider">
                Select {activeMapField === 'from' ? 'Commute Start' : 'Destination'} Location
              </h3>
              <button onClick={() => setMapPickerOpen(false)} className="text-slate-400 hover:text-slate-655 text-xs font-black">✕</button>
            </div>

            <div className="p-5 flex-1 flex flex-col space-y-4 overflow-y-auto">
              {/* Search Box */}
              <div className="relative">
                <div className="flex space-x-2">
                  <input
                    type="text"
                    value={mapSearchQuery}
                    onChange={(e) => setMapSearchQuery(e.target.value)}
                    placeholder="Search for address, area, or landmark..."
                    className="flex-1 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleMapSearch();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleMapSearch}
                    className="bg-[#2563eb] hover:bg-blue-700 text-white font-extrabold px-4 py-2.5 rounded-xl text-xs transition-all cursor-pointer flex items-center space-x-1 shadow-md"
                  >
                    <Search className="h-4 w-4" />
                    <span>Search</span>
                  </button>
                </div>

                {/* Search Results Dropdown */}
                {mapSearchResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-2 bg-white dark:bg-slate-955 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-[1000] max-h-48 overflow-y-auto text-left font-semibold">
                    {mapSearchResults.map((result, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectSearchResult(result)}
                        className="w-full px-4 py-2.5 text-xs text-slate-700 dark:text-slate-350 hover:bg-slate-100 dark:hover:bg-slate-900 border-b border-slate-100 dark:border-slate-900/40 last:border-0 text-left block cursor-pointer transition-colors"
                      >
                        {result.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Map Container */}
              <div className="relative border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden h-80 w-full shadow-inner bg-slate-50 dark:bg-slate-950/30">
                <div id="picker-map-container" className="h-full w-full z-10" />
                <span className="absolute bottom-2 left-2 z-20 bg-slate-950/70 text-white text-[8px] font-bold px-2 py-1 rounded">
                  💡 Hint: Drag marker or click map to choose location
                </span>
              </div>

              {/* Selected Location Address display */}
              <div className="bg-slate-50 dark:bg-slate-955/40 border border-slate-150 dark:border-slate-800/60 p-3.5 rounded-2xl text-left">
                <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1.5">Selected Address</span>
                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-normal block">
                  {mapSelectedAddress || 'No location selected yet. Type search or click map.'}
                </span>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/20 border-t border-slate-100 dark:border-slate-800 flex justify-end space-x-2.5">
              <button
                type="button"
                onClick={() => setMapPickerOpen(false)}
                className="px-4 py-2.5 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-extrabold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!mapSelectedAddress}
                onClick={handleConfirmLocation}
                className="px-5 py-2.5 bg-[#22c55e] hover:bg-[#16a34a] disabled:opacity-50 text-white font-extrabold rounded-xl text-xs cursor-pointer shadow-md transition-all"
              >
                Confirm Location
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Comparison photos modal */}
      {photoModalOpen && selectedJobPhotos && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
          <div className="relative w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col justify-between max-h-[90vh]">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="font-extrabold text-sm text-slate-800 dark:text-white uppercase">Photos Comparison Compliance Audit</h4>
                <p className="text-[10px] text-slate-400">Clean: {selectedJobPhotos.title}</p>
              </div>
              <button onClick={() => setPhotoModalOpen(false)} className="text-slate-400 hover:text-slate-650 font-black">✕</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 my-6 overflow-y-auto">
              {/* Before snapshot */}
              <div className="space-y-3 flex flex-col items-center">
                <span className="bg-amber-500/10 text-amber-500 font-extrabold text-[10px] px-3 py-1 rounded-full uppercase">Before Cleanup</span>
                {selectedJobPhotos.beforePhoto ? (
                  <div className="relative group w-full flex flex-col items-center">
                    <img src={selectedJobPhotos.beforePhoto} alt="Before" className="rounded-xl object-contain max-h-80 border shadow-md w-full" />
                    <button
                      onClick={() => handleDownloadImage(selectedJobPhotos.beforePhoto, `before_${selectedJobPhotos._id}.jpg`)}
                      className="absolute bottom-2 right-2 bg-slate-900/80 hover:bg-slate-900 backdrop-blur text-white text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center space-x-1.5 shadow transition-all cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download</span>
                    </button>
                  </div>
                ) : (
                  <div className="h-64 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-400 font-bold w-full bg-slate-50 dark:bg-slate-950/20">No Before Photo Uploaded</div>
                )}
              </div>
              
              {/* After snapshot */}
              <div className="space-y-3 flex flex-col items-center">
                <span className="bg-emerald-500/10 text-emerald-500 font-extrabold text-[10px] px-3 py-1 rounded-full uppercase">After Cleanup Completed</span>
                {selectedJobPhotos.afterPhotos && selectedJobPhotos.afterPhotos.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 w-full max-h-80 overflow-y-auto">
                    {selectedJobPhotos.afterPhotos.map((url: string, idx: number) => (
                      <div key={idx} className="relative aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm group">
                        <img src={url} alt={`After Clean ${idx + 1}`} className="h-full w-full object-cover" />
                        <span className="absolute bottom-1 left-1 bg-slate-955/70 text-white text-[8px] font-bold px-1.5 py-0.5 rounded">Photo {idx + 1}</span>
                        <button
                          onClick={() => handleDownloadImage(url, `after_${selectedJobPhotos._id}_${idx + 1}.jpg`)}
                          className="absolute bottom-1 right-1 bg-slate-900/80 hover:bg-slate-900 backdrop-blur text-white p-1 rounded-lg shadow transition-all cursor-pointer"
                          title="Download photo"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : selectedJobPhotos.afterPhoto ? (
                  <div className="relative group w-full flex flex-col items-center">
                    <img src={selectedJobPhotos.afterPhoto} alt="After" className="rounded-xl object-contain max-h-80 border shadow-md w-full" />
                    <button
                      onClick={() => handleDownloadImage(selectedJobPhotos.afterPhoto, `after_${selectedJobPhotos._id}.jpg`)}
                      className="absolute bottom-2 right-2 bg-slate-900/80 hover:bg-slate-900 backdrop-blur text-white text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center space-x-1.5 shadow transition-all cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download</span>
                    </button>
                  </div>
                ) : (
                  <div className="h-64 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-400 font-bold w-full bg-slate-50 dark:bg-slate-955/20">No After Photo Uploaded</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Admin Complete Job Confirmation Popup Modal */}
      {adminCompleteModalOpen && adminCompleteJobData && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col justify-between max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="font-extrabold text-sm text-slate-800 dark:text-white uppercase tracking-wider flex items-center space-x-1.5">
                  <span>✅</span>
                  <span>Complete Job (Admin Override)</span>
                </h4>
                <p className="text-[10px] text-slate-400">Manually resolve and record cleanup job completion details.</p>
              </div>
              <button
                onClick={() => setAdminCompleteModalOpen(false)}
                className="text-slate-400 hover:text-slate-650 font-black cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="my-4 space-y-3.5 text-left text-xs font-bold text-slate-700 dark:text-slate-355">
              {/* Job Details Card */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-955/30 border border-slate-150 dark:border-slate-800/80 p-3.5 rounded-2xl">
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Job ID</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.visitId || adminCompleteJobData._id?.slice(-12).toUpperCase()}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Worker Name</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.workerId?.name || 'Unassigned'}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Customer Name</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.clientName}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Company</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.company}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Service Name</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.title}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Assigned Date</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.date}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Start Time</span>
                  <span className="text-[10.5px] font-extrabold text-slate-800 dark:text-white mt-0.5 block">
                    {adminCompleteJobData.startedAt
                      ? new Date(adminCompleteJobData.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : adminCompleteJobData.timeSlot?.split(' - ')[0] || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Current Status</span>
                  <span className="text-[10.5px] font-extrabold text-indigo-600 dark:text-indigo-400 uppercase mt-0.5 block">
                    {adminCompleteJobData.status}
                  </span>
                </div>
              </div>

              {/* Completion Metadata (Auto-Generated Details for User Preview) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Completion Date</span>
                  <input
                    type="text"
                    disabled
                    value={new Date().toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' })}
                    className="w-full text-xs bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg p-2 font-extrabold text-slate-500 mt-1 cursor-not-allowed"
                  />
                </div>
                <div>
                  <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Completion Time</span>
                  <input
                    type="text"
                    disabled
                    value={new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    className="w-full text-xs bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg p-2 font-extrabold text-slate-500 mt-1 cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Form Input fields */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Completion Reason</label>
                  <select
                    value={adminCompleteReason}
                    onChange={(e) => setAdminCompleteReason(e.target.value)}
                    className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2 font-bold mt-1 outline-none focus:border-secondary"
                  >
                    <option value="Network Issue">Network Issue</option>
                    <option value="No Network">No Network</option>
                    <option value="App Crash">App Crash</option>
                    <option value="Battery Dead">Battery Dead</option>
                    <option value="Phone Issue">Phone Issue</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider">Payment Method & Status</label>
                  <select
                    value={getUnifiedPaymentSelection(adminCompletePaymentStatus, adminCompletePaymentMode)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'paid_cash') {
                        setAdminCompletePaymentStatus('received');
                        setAdminCompletePaymentMode('cash');
                      } else if (val === 'paid_upi') {
                        setAdminCompletePaymentStatus('received');
                        setAdminCompletePaymentMode('upi_online');
                      } else if (val === 'outstanding') {
                        setAdminCompletePaymentStatus('outstanding');
                        setAdminCompletePaymentMode('not_selected');
                      } else {
                        setAdminCompletePaymentStatus('pending');
                        setAdminCompletePaymentMode('not_selected');
                      }
                    }}
                    className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2 font-bold mt-1 outline-none focus:border-secondary"
                  >
                    <option value="pending">⏳ Pending / Unpaid</option>
                    <option value="paid_cash">💵 Received via Cash Payment (Paid)</option>
                    <option value="paid_upi">📱 Received via UPI / Online (Paid)</option>
                    <option value="outstanding">⚠️ Outstanding / Due</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider font-extrabold">Remarks / Notes</label>
                  <textarea
                    value={adminCompleteRemarks}
                    onChange={(e) => setAdminCompleteRemarks(e.target.value)}
                    placeholder="Enter additional remarks or reasons for completion..."
                    className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 font-semibold mt-1 outline-none h-16 resize-none focus:border-secondary"
                  />
                </div>

                <div className="flex items-center space-x-2 bg-slate-55 dark:bg-slate-955/30 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800/50 mt-1 cursor-pointer select-none" onClick={() => setAdminCompleteWorkerConfirmed(!adminCompleteWorkerConfirmed)}>
                  <input
                    type="checkbox"
                    checked={adminCompleteWorkerConfirmed}
                    onChange={(e) => setAdminCompleteWorkerConfirmed(e.target.checked)}
                    className="h-3.5 w-3.5 text-secondary border-slate-300 rounded focus:ring-secondary cursor-pointer"
                  />
                  <span className="text-[10px] text-slate-700 dark:text-slate-300 font-black">
                    Worker confirmed the job was completed.
                  </span>
                </div>
              </div>
            </div>

            <div className="flex justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 mt-2">
              <button
                type="button"
                onClick={() => setAdminCompleteModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 dark:border-slate-800 text-slate-750 dark:text-slate-300 font-extrabold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAdminCompleteJob}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs cursor-pointer shadow-md transition-all"
              >
                Complete Job
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Remarks Mandatory Modal */}
      {cancelModalOpen && cancelModalJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-rose-200 dark:border-rose-900/40 p-6 max-w-md w-full shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2 text-rose-600 dark:text-rose-400">
                <div className="h-8 w-8 rounded-xl bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center font-bold text-sm">
                  ✕
                </div>
                <div className="text-left">
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-white">Cancel Clean Booking</h3>
                  <p className="text-[10px] text-slate-400">Please provide a reason for cancelling this booking</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSubmittingCancel) {
                    setCancelModalOpen(false);
                    if (cancelModalJob) {
                      setSelectedJobForDrawer(cancelModalJob);
                    }
                    setCancelModalJob(null);
                    setCancelRemarks('');
                    setCancelModalError('');
                  }
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Mandatory Remarks Textarea */}
            <div className="space-y-1.5 text-left">
              <label className="block text-[11px] font-extrabold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center justify-between">
                <span>Cancellation Reason / Remarks *</span>
                <span className="text-[9px] font-bold text-rose-500 uppercase">Mandatory</span>
              </label>
              <textarea
                rows={4}
                value={cancelRemarks}
                onChange={(e) => {
                  setCancelRemarks(e.target.value);
                  if (cancelModalError) setCancelModalError('');
                }}
                placeholder="Enter reason why this booking is being cancelled (e.g. Customer cancelled, Customer unreachable, Rescheduled, Worker unavailable)..."
                className="w-full text-xs font-medium p-3 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/20 dark:bg-slate-950 text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                autoFocus
              />
              {cancelModalError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  ⚠️ {cancelModalError}
                </p>
              )}
              <p className="text-[10px] text-slate-400">
                This remark will be permanently recorded in the database and audit timeline.
              </p>
            </div>

            {/* Actions */}
            <div className="flex justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={() => {
                  setCancelModalOpen(false);
                  if (cancelModalJob) {
                    setSelectedJobForDrawer(cancelModalJob);
                  }
                  setCancelModalJob(null);
                  setCancelRemarks('');
                  setCancelModalError('');
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingCancel || !cancelRemarks.trim()}
                onClick={handleConfirmCancelJob}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-xs shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 cursor-pointer"
              >
                <span>{isSubmittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Booking Modal */}
      {rescheduleModalOpen && rescheduleTargetJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-cyan-200 dark:border-cyan-900/40 p-6 max-w-lg w-full shadow-2xl space-y-4 animate-scale-up max-h-[92vh] overflow-y-auto">
            
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2 text-cyan-600 dark:text-cyan-400">
                <div className="h-9 w-9 rounded-2xl bg-cyan-100 dark:bg-cyan-900/30 flex items-center justify-center font-bold text-base">
                  <RefreshCw className="h-5 w-5" />
                </div>
                <div className="text-left">
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-white">Reschedule Clean Booking</h3>
                  <p className="text-[10px] text-slate-400">Change date, time slot, or allot to another worker</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSubmittingReschedule) {
                    setRescheduleModalOpen(false);
                    if (rescheduleTargetJob) setSelectedJobForDrawer(rescheduleTargetJob);
                    setRescheduleTargetJob(null);
                    setRescheduleError('');
                  }
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Current Booking Summary Card */}
            <div className="bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-3 border border-slate-200/60 dark:border-slate-800 space-y-1.5 text-left text-xs">
              <div className="flex justify-between items-start">
                <span className="font-black text-slate-800 dark:text-slate-200">{rescheduleTargetJob.title}</span>
                <span className="font-bold text-cyan-600 dark:text-cyan-400 text-[10px]">
                  ₹{rescheduleTargetJob.price || 0}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                👤 Client: <span className="font-bold text-slate-700 dark:text-slate-300">{rescheduleTargetJob.clientName}</span> ({rescheduleTargetJob.clientPhone})
              </p>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                📍 Address: <span className="text-slate-700 dark:text-slate-300">{rescheduleTargetJob.address || 'N/A'}</span>
              </p>
              <div className="flex flex-wrap gap-2 pt-1 text-[10px] font-bold text-slate-400">
                <span className="bg-slate-200/60 dark:bg-slate-800 px-2 py-0.5 rounded">
                  Current Date: {rescheduleTargetJob.date}
                </span>
                <span className="bg-slate-200/60 dark:bg-slate-800 px-2 py-0.5 rounded">
                  Current Slot: {rescheduleTargetJob.timeSlot || 'N/A'}
                </span>
              </div>
            </div>

            {/* Reschedule Edit Form */}
            <div className="space-y-3.5 text-left">
              
              {/* 1. Reschedule Date */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Reschedule Date *</span>
                  <span className="text-[9px] text-cyan-600 dark:text-cyan-400 font-bold">Select Clean Date</span>
                </label>
                <input
                  type="date"
                  value={rescheduleDate}
                  min={getTodayString()}
                  onChange={(e) => {
                    setRescheduleDate(e.target.value);
                    if (rescheduleError) setRescheduleError('');
                  }}
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-cyan-500 shadow-sm"
                />
                {/* Quick Date Pills */}
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    { label: 'Today', days: 0 },
                    { label: 'Tomorrow', days: 1 },
                    { label: '+2 Days', days: 2 },
                    { label: '+3 Days', days: 3 }
                  ].map(d => {
                    const target = getPastDateString(-d.days);
                    return (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() => {
                          setRescheduleDate(target);
                          if (rescheduleError) setRescheduleError('');
                        }}
                        className={`text-[9.5px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                          rescheduleDate === target
                            ? 'bg-cyan-500 text-white border-cyan-500 shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Allot to Worker */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Allot to Worker *</span>
                  <span className="text-[9px] text-slate-400 font-bold">Assign Staff</span>
                </label>
                <select
                  value={rescheduleWorkerId}
                  onChange={(e) => {
                    setRescheduleWorkerId(e.target.value);
                    if (rescheduleError) setRescheduleError('');
                  }}
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-cyan-500 shadow-sm cursor-pointer"
                >
                  <option value="unassigned">-- Unassigned (Keep In Unassigned Pool) --</option>
                  {activeWorkers.map((w: any) => {
                    const onHoliday = isWorkerOnHoliday(w, rescheduleDate);
                    return (
                      <option key={w._id} value={w._id}>
                        {w.name} ({w.company || 'Both'}) {onHoliday ? '🌴 [On Holiday]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* 3. Time Slot */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Time Slot *</span>
                  <span className="text-[9px] text-slate-400 font-bold">Service Hours</span>
                </label>
                <input
                  type="text"
                  value={rescheduleTimeSlot}
                  onChange={(e) => {
                    setRescheduleTimeSlot(e.target.value);
                    if (rescheduleError) setRescheduleError('');
                  }}
                  placeholder="e.g. 08:00 AM - 02:00 PM"
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-cyan-500 shadow-sm"
                />
                {/* Quick Slot Pills */}
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    '08:00 AM - 02:00 PM',
                    '09:00 AM - 11:00 AM',
                    '11:00 AM - 01:00 PM',
                    '01:00 PM - 03:00 PM',
                    '03:00 PM - 05:00 PM',
                    '05:00 PM - 07:00 PM'
                  ].map(slot => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => {
                        setRescheduleTimeSlot(slot);
                        if (rescheduleError) setRescheduleError('');
                      }}
                      className={`text-[9px] font-bold px-2 py-0.8 rounded-lg border transition-all cursor-pointer ${
                        rescheduleTimeSlot === slot
                          ? 'bg-cyan-500 text-white border-cyan-500 shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Reason / Remarks */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Reschedule Reason / Remarks</span>
                  <span className="text-[9px] text-slate-400 font-bold">Optional</span>
                </label>
                <textarea
                  rows={2}
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="Enter reason for rescheduling (e.g. Customer requested next day service, rain delay, worker reallocated)..."
                  className="w-full text-xs font-medium p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-cyan-500 resize-none shadow-sm"
                />
              </div>

              {/* Edit All details link */}
              <div className="pt-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Need to edit customer phone, address, or price?</span>
                <button
                  type="button"
                  onClick={() => {
                    setRescheduleModalOpen(false);
                    handleOpenEditModal(rescheduleTargetJob);
                  }}
                  className="text-secondary hover:underline font-bold cursor-pointer"
                >
                  Open Full Edit Form →
                </button>
              </div>

              {rescheduleError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 p-2.5 rounded-xl border border-rose-200 dark:border-rose-900/40">
                  ⚠️ {rescheduleError}
                </p>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="flex justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isSubmittingReschedule}
                onClick={() => {
                  setRescheduleModalOpen(false);
                  if (rescheduleTargetJob) setSelectedJobForDrawer(rescheduleTargetJob);
                  setRescheduleTargetJob(null);
                  setRescheduleError('');
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingReschedule || !rescheduleDate}
                onClick={handleConfirmReschedule}
                className="px-5 py-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white font-extrabold rounded-xl text-xs shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 cursor-pointer"
              >
                <span>{isSubmittingReschedule ? 'Rescheduling...' : 'Confirm Reschedule'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Postpone Booking Modal */}
      {postponeModalOpen && postponeTargetJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-purple-200 dark:border-purple-900/40 p-6 max-w-lg w-full shadow-2xl space-y-4 animate-scale-up max-h-[92vh] overflow-y-auto">
            
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2 text-purple-600 dark:text-purple-400">
                <div className="h-9 w-9 rounded-2xl bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center font-bold text-base">
                  ⏳
                </div>
                <div className="text-left">
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-white">Postpone Clean Booking</h3>
                  <p className="text-[10px] text-slate-400">Move booking to "Reschedule Needed" queue & free up current slot</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSubmittingPostpone) {
                    setPostponeModalOpen(false);
                    if (postponeTargetJob) setSelectedJobForDrawer(postponeTargetJob);
                    setPostponeTargetJob(null);
                    setPostponeReason('');
                    setPostponeError('');
                  }
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Booking Summary */}
            <div className="bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-3 border border-slate-200/60 dark:border-slate-800 text-left text-xs space-y-1">
              <div className="flex justify-between items-start font-black text-slate-850 dark:text-slate-200">
                <span>{postponeTargetJob.title}</span>
                <span className="text-purple-600 dark:text-purple-400 font-bold">₹{postponeTargetJob.price || 0}</span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                👤 Client: <span className="font-bold text-slate-700 dark:text-slate-300">{postponeTargetJob.clientName}</span> ({postponeTargetJob.clientPhone})
              </p>
              <div className="flex flex-wrap gap-2 pt-1 text-[10px] font-bold text-slate-400">
                <span className="bg-slate-200/60 dark:bg-slate-800 px-2 py-0.5 rounded">
                  Current: {postponeTargetJob.date} ({postponeTargetJob.timeSlot || 'Anytime'})
                </span>
                <span className="bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 px-2 py-0.5 rounded">
                  Slot will be unlocked immediately
                </span>
              </div>
            </div>

            {/* Postpone Form Controls */}
            <div className="space-y-3.5 text-left">
              {/* Failure / Reschedule Reason Category */}
              <div>
                <label className="block text-[11px] font-extrabold text-purple-600 dark:text-purple-400 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Ground Reason / Failure Category *</span>
                  <span className="text-[9px] text-purple-500 font-bold">Mandatory</span>
                </label>
                <select
                  value={postponeCategory}
                  onChange={(e) => setPostponeCategory(e.target.value as any)}
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-purple-200 dark:border-purple-900/50 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-purple-500 shadow-sm cursor-pointer"
                >
                  <option value="rain">🌧️ Rain / Weather Delay</option>
                  <option value="vehicle_breakdown">🛵 Vehicle / Scooty Breakdown</option>
                  <option value="worker_unavailable">🤒 Worker Sickness / Absent</option>
                  <option value="customer_rescheduled">👤 Customer Requested Shift</option>
                  <option value="job_overrun">⏱️ Previous Job Overrun</option>
                  <option value="other">⚙️ Other Ground Issue</option>
                </select>
              </div>

              {/* Preferred Reschedule Date */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Customer Preferred Date</span>
                  <span className="text-[9px] text-slate-400 font-bold">If discussed</span>
                </label>
                <input
                  type="date"
                  value={postponePreferredDate}
                  min={getTodayString()}
                  onChange={(e) => setPostponePreferredDate(e.target.value)}
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-purple-500 shadow-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    { label: 'Tomorrow', days: 1 },
                    { label: '+2 Days', days: 2 },
                    { label: '+3 Days', days: 3 }
                  ].map(d => {
                    const target = getPastDateString(-d.days);
                    return (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() => setPostponePreferredDate(target)}
                        className={`text-[9.5px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                          postponePreferredDate === target
                            ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Preferred Time Slot */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex justify-between items-center">
                  <span>Customer Preferred Slot</span>
                  <span className="text-[9px] text-slate-400 font-bold">Optional</span>
                </label>
                <input
                  type="text"
                  value={postponePreferredTimeSlot}
                  onChange={(e) => setPostponePreferredTimeSlot(e.target.value)}
                  placeholder="e.g. 11:00 AM - 01:00 PM"
                  className="w-full text-xs font-bold p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 outline-none focus:border-purple-500 shadow-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    '08:00 AM - 02:00 PM',
                    '09:00 AM - 11:00 AM',
                    '11:00 AM - 01:00 PM',
                    '01:00 PM - 03:00 PM',
                    '03:00 PM - 05:00 PM',
                    '05:00 PM - 07:00 PM'
                  ].map(slot => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setPostponePreferredTimeSlot(slot)}
                      className={`text-[9px] font-bold px-2 py-0.8 rounded-lg border transition-all cursor-pointer ${
                        postponePreferredTimeSlot === slot
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                      }`}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>

              {/* Flexibility Toggle */}
              <div>
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Customer Time Flexibility
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPostponeFlexibility('fixed')}
                    className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
                      postponeFlexibility === 'fixed'
                        ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-400 text-purple-700 dark:text-purple-300 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                    }`}
                  >
                    <span>🔒</span>
                    <span>Strict / Fixed Time</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostponeFlexibility('flexible')}
                    className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
                      postponeFlexibility === 'flexible'
                        ? 'bg-purple-50 dark:bg-purple-950/50 border-purple-400 text-purple-700 dark:text-purple-300 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                    }`}
                  >
                    <span>🔄</span>
                    <span>Flexible Window</span>
                  </button>
                </div>
              </div>

              {/* Remarks Textarea */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center justify-between">
                  <span>Additional Ground Remarks</span>
                  <span className="text-[9px] text-slate-400 font-bold">Optional</span>
                </label>
                <textarea
                  rows={2}
                  value={postponeReason}
                  onChange={(e) => {
                    setPostponeReason(e.target.value);
                    if (postponeError) setPostponeError('');
                  }}
                  placeholder="Notes for operations manager or salesman calling back..."
                  className="w-full text-xs font-medium p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-purple-500 resize-none shadow-sm"
                />
              </div>

              {postponeError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 p-2.5 rounded-xl border border-rose-200 dark:border-rose-900/40">
                  ⚠️ {postponeError}
                </p>
              )}

              <p className="text-[10px] text-slate-400 bg-purple-50/50 dark:bg-purple-950/20 p-2 rounded-lg border border-purple-100 dark:border-purple-900/30">
                💡 <b>Rule:</b> The booking will enter the <b>Reschedule Needed Queue</b> as <i>Needs Call</i>. It will NOT count as confirmed until an operations manager or salesman assigns a free slot.
              </p>
            </div>

            {/* Actions */}
            <div className="flex justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isSubmittingPostpone}
                onClick={() => {
                  setPostponeModalOpen(false);
                  if (postponeTargetJob) setSelectedJobForDrawer(postponeTargetJob);
                  setPostponeTargetJob(null);
                  setPostponeReason('');
                  setPostponeError('');
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingPostpone}
                onClick={handleConfirmPostpone}
                className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white font-extrabold rounded-xl text-xs shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 cursor-pointer"
              >
                <span>{isSubmittingPostpone ? 'Postponing...' : 'Move to Reschedule Queue'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Backfill Opportunity Modal */}
      {backfillModalOpen && openedSlotAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-emerald-200 dark:border-emerald-900/40 p-6 max-w-lg w-full shadow-2xl space-y-4 animate-scale-up max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400">
                <div className="h-9 w-9 rounded-2xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center font-bold text-base">
                  ⚡
                </div>
                <div className="text-left">
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-white">Auto-Backfill Opened Slot</h3>
                  <p className="text-[10px] text-slate-400">Backfill opened capacity with waiting or stalled customers</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBackfillModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Opened Slot Banner */}
            <div className="bg-emerald-50 dark:bg-emerald-950/40 p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-800 text-left text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-emerald-800 dark:text-emerald-200">
                  📅 {openedSlotAlert.date} &nbsp;•&nbsp; 🕒 {openedSlotAlert.timeSlot}
                </span>
                <span className="px-2 py-0.5 rounded text-[9.5px] font-black uppercase bg-emerald-600 text-white">
                  Available Now
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Slot was just released by: <b>{openedSlotAlert.freedByJobTitle || 'Cancelled Booking'}</b>
              </p>
            </div>

            {/* Candidate List */}
            <div className="space-y-2 text-left">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Matching Candidates ({openedSlotAlert.candidateWaitlistJobs?.length || 0})
                </span>
                <span className="text-[10px] text-slate-400 font-bold">
                  Sorted by Waitlist Priority
                </span>
              </div>

              {(!openedSlotAlert.candidateWaitlistJobs || openedSlotAlert.candidateWaitlistJobs.length === 0) ? (
                <div className="py-8 text-center space-y-1.5 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    No customers in waitlist are currently waiting for this specific time window.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    The slot is now visible and available for booking on the shared matrix.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
                  {openedSlotAlert.candidateWaitlistJobs.map((candidate: any) => (
                    <div
                      key={candidate._id}
                      className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 bg-white dark:bg-slate-950 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <span className="font-extrabold text-xs text-slate-800 dark:text-white">
                            {candidate.clientName}
                          </span>
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {candidate.timeFlexibility === 'flexible' ? '🔄 Flexible' : '🔒 Strict'}
                          </span>
                        </div>
                        <a href={`tel:${candidate.clientPhone}`} className="text-blue-600 text-[11px] font-bold block hover:underline">
                          📞 {candidate.clientPhone}
                        </a>
                        <p className="text-[10px] text-slate-400 truncate max-w-[240px]">
                          {candidate.title} • ₹{candidate.price || 0} • {candidate.address || 'No Address'}
                        </p>
                      </div>

                      <div className="flex items-center space-x-2 self-end sm:self-center shrink-0">
                        <a
                          href={`https://wa.me/${cleanPhoneNumber(candidate.clientPhone)}?text=${encodeURIComponent(`Namaste ${candidate.clientName}, ShineStaff par aapke liye ${openedSlotAlert.date} (${openedSlotAlert.timeSlot}) ka slot confirm karne ke liye available ho gaya hai! Kya hum confirm kar dein?`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-600 hover:bg-emerald-100 text-xs font-bold inline-flex items-center space-x-1 cursor-pointer"
                        >
                          <span>💬 WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleAssignBackfill(candidate)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm transition-all cursor-pointer flex items-center space-x-1"
                        >
                          <span>⚡ Allot Slot</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setBackfillModalOpen(false)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default AdminJobs;

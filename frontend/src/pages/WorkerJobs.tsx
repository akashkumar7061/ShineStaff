import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import CameraCapture from '../components/CameraCapture';
import AppJobPanel from '../components/AppJobPanel';
import GPSAddress from '../components/GPSAddress';
import { Link } from 'react-router-dom';
import { getJobMapUrl, openJobLocationInMaps } from '../utils/mapUtils';
import { compressAndWatermarkImage, getCurrentCoords } from '../utils/imageUtils';
import {
  Camera,
  CheckCircle,
  Clock,
  MapPin,
  Play,
  Navigation,
  Info,
  ShieldAlert,
  ClipboardList,
  Edit,
  Save,
  CheckCircle2,
  X,
  Search,
  Calendar,
  Phone,
  QrCode,
  Copy,
  ChevronRight,
  ArrowLeft,
  Package,
  Send,
  Sparkles,
  Edit3,
  Plus,
  Trash2,
  Loader2
} from 'lucide-react';

const getTodayString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTomorrowString = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getInTwoDaysString = () => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPaymentBadge = (paymentStatus?: string, paymentMode?: string) => {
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
    <span className={`inline-block text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ml-1 ${bgClass}`}>
      {text}{modeSuffix}
    </span>
  );
};

const WorkerJobs: React.FC = () => {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'all' | 'pending' | 'accepted' | 'started' | 'completed'>('all');

  // Interactive cleanup sheet modal state
  const [selectedJob, setSelectedJob] = useState<any | null>(null);

  // Shutter control
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraType, setCameraType] = useState<'before' | 'after' | 'missed'>('before');

  // Temporary snaps inside form
  const [tempBeforePhoto, setTempBeforePhoto] = useState<string | null>(null);
  const [tempAfterPhotos, setTempAfterPhotos] = useState<string[]>(['', '', '', '', '']);
  const [tempAfterPhotosGPS, setTempAfterPhotosGPS] = useState<({ lat: number; lng: number } | null)[]>([null, null, null, null, null]);
  const [activeAfterPhotoIndex, setActiveAfterPhotoIndex] = useState<number | null>(null);
  const [tempKms, setTempKms] = useState('');
  const [tempNotes, setTempNotes] = useState('');
  const [tempPaymentMode, setTempPaymentMode] = useState<'cash' | 'upi_online' | 'not_selected'>('not_selected');
  const [mappedQR, setMappedQR] = useState<any>(null);
  const [loadingQR, setLoadingQR] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [filterDate, setFilterDate] = useState(getTodayString());
  const [searchQuery, setSearchQuery] = useState('');

  // Camera & sequential step state
  const [isUploadingBefore, setIsUploadingBefore] = useState(false);
  const [isUploadingAfter, setIsUploadingAfter] = useState(false);
  const [showAfterPhotoPrompt, setShowAfterPhotoPrompt] = useState(false);


  // Cancellation / Rejection modal state for Worker
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelTargetJob, setCancelTargetJob] = useState<any | null>(null);
  const [cancelActionType, setCancelActionType] = useState<'reject' | 'cancel'>('reject');
  const [cancelRemarks, setCancelRemarks] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  // Quick Material Request modal state
  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [materialCatalog, setMaterialCatalog] = useState<any[]>([]);
  const [quickMaterialItems, setQuickMaterialItems] = useState<{ selectedCatalog: string; customName: string; quantity: string }[]>([
    { selectedCatalog: '', customName: '', quantity: '1 Unit' }
  ]);
  const [materialNeededByDate, setMaterialNeededByDate] = useState<string>(getTodayString());
  const [materialUrgency, setMaterialUrgency] = useState<'Normal' | 'Urgent' | 'Critical'>('Normal');
  const [materialReason, setMaterialReason] = useState('');
  const [submittingMaterial, setSubmittingMaterial] = useState(false);

  useEffect(() => {
    if (materialModalOpen && materialCatalog.length === 0) {
      api.get('/material-requests/catalog')
        .then(res => setMaterialCatalog(res.data))
        .catch(err => console.error('Error fetching catalog:', err));
    }
  }, [materialModalOpen]);

  const handleAddQuickMaterialItem = () => {
    setQuickMaterialItems([
      ...quickMaterialItems,
      { selectedCatalog: '', customName: '', quantity: '1 Unit' }
    ]);
  };

  const handleRemoveQuickMaterialItem = (index: number) => {
    if (quickMaterialItems.length <= 1) return;
    setQuickMaterialItems(quickMaterialItems.filter((_, idx) => idx !== index));
  };

  const handleQuickMaterialItemChange = (index: number, field: 'selectedCatalog' | 'customName' | 'quantity', val: string) => {
    const updated = [...quickMaterialItems];
    updated[index][field] = val;

    if (field === 'selectedCatalog' && val && val !== '__CUSTOM__') {
      const found = materialCatalog.find(c => c.name === val);
      if (found && found.defaultUnit && updated[index].quantity === '1 Unit') {
        updated[index].quantity = found.defaultUnit;
      }
    }

    setQuickMaterialItems(updated);
  };

  const handleQuickMaterialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = quickMaterialItems
      .map(it => {
        const itemName = it.selectedCatalog === '__CUSTOM__' ? it.customName.trim() : it.selectedCatalog.trim();
        return { itemName, quantity: it.quantity.trim() || '1 Unit' };
      })
      .filter(it => it.itemName !== '');

    if (validItems.length === 0) {
      alert('Please select or specify at least one material.');
      return;
    }

    setSubmittingMaterial(true);
    try {
      const res = await api.post('/material-requests/request', {
        items: validItems,
        urgency: materialUrgency,
        neededByDate: materialNeededByDate,
        reason: materialReason.trim()
      });

      alert('Material request submitted to Admin successfully!');
      setMaterialModalOpen(false);
      setQuickMaterialItems([{ selectedCatalog: '', customName: '', quantity: '1 Unit' }]);
      setMaterialNeededByDate(getTodayString());
      setMaterialUrgency('Normal');
      setMaterialReason('');

      if (res.data?.directWaUrl) {
        if (window.confirm('Request submitted! Would you also like to send a direct WhatsApp update to Admin?')) {
          window.open(res.data.directWaUrl, '_blank');
        }
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to submit material request');
    } finally {
      setSubmittingMaterial(false);
    }
  };

  const handleConfirmWorkerCancel = async () => {
    if (!cancelRemarks.trim()) {
      setCancelError('Cancellation remarks / reason is mandatory. Please enter a reason.');
      return;
    }
    if (!cancelTargetJob?._id) return;

    setIsSubmittingCancel(true);
    setCancelError('');
    try {
      if (cancelActionType === 'reject') {
        await api.put(`/jobs/${cancelTargetJob._id}/reject`, {
          reason: cancelRemarks.trim()
        });
        window.dispatchEvent(new CustomEvent('socket-update', { detail: { type: 'JOB_REJECTED', jobId: cancelTargetJob._id } }));
        alert('Job rejected.');
      } else {
        await api.put(`/jobs/${cancelTargetJob._id}/cancel`, {
          reason: cancelRemarks.trim()
        });
        window.dispatchEvent(new CustomEvent('socket-update', { detail: { type: 'JOB_CANCELLED', jobId: cancelTargetJob._id } }));
        alert('Job cancelled successfully.');
      }

      setCancelModalOpen(false);
      setCancelTargetJob(null);
      setCancelRemarks('');
      setSelectedJob(null);
      fetchJobs();
    } catch (err: any) {
      setCancelError(err.response?.data?.message || 'Failed to process cancellation. Please try again.');
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  // Auto-fetch mapped company QR code whenever UPI/Online is selected
  useEffect(() => {
    if (tempPaymentMode === 'upi_online' && selectedJob?.company) {
      setLoadingQR(true);
      api.get(`/qr/company/${selectedJob.company}`)
        .then(res => setMappedQR(res.data))
        .catch(err => console.error('Failed to fetch company QR:', err))
        .finally(() => setLoadingQR(false));
    } else {
      setMappedQR(null);
    }
  }, [tempPaymentMode, selectedJob]);

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const res = await api.get('/jobs');
      const activeJobs = (res.data || []).filter((j: any) => j.status !== 'cancelled' && j.status !== 'rejected' && j.status !== 'postponed');
      setJobs(activeJobs);
    } catch (err) {
      console.error('Failed to fetch worker jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();

    const handleSocketUpdate = (e: Event) => {
      const customEvent = e as CustomEvent;
      const type = customEvent.detail?.type;
      const jobId = customEvent.detail?.jobId;
      if (
        type === 'NEW_JOB' ||
        type === 'JOB_STARTED' ||
        type === 'JOB_COMPLETED' ||
        type === 'JOB_CANCELLED' ||
        type === 'JOB_REJECTED' ||
        type === 'JOB_DELETED'
      ) {
        if ((type === 'JOB_CANCELLED' || type === 'JOB_REJECTED' || type === 'JOB_DELETED') && jobId) {
          setSelectedJob((prev: any) => prev?._id === jobId ? null : prev);
        }
        fetchJobs();
      }
    };
    window.addEventListener('socket-update', handleSocketUpdate);
    return () => window.removeEventListener('socket-update', handleSocketUpdate);
  }, []);

  useEffect(() => {
    if (loading || jobs.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const startJobId = params.get('startJobId');
    const autoCamera = params.get('autoCamera');
    if (startJobId) {
      const targetJob = jobs.find(j => j._id === startJobId);
      if (targetJob) {
        openWorkSheet(targetJob);
        if (autoCamera === 'true' && targetJob.status === 'pending') {
          setCameraType('before');
          setCameraActive(true);
        }
        const newUrl = window.location.pathname;
        window.history.replaceState({}, document.title, newUrl);
      }
    }
  }, [jobs, loading]);

  const openWorkSheet = (job: any) => {
    setSelectedJob(job);
    setTempBeforePhoto(job.beforePhoto || null);
    setShowAfterPhotoPrompt(false);
    setIsUploadingBefore(false);
    setIsUploadingAfter(false);
    if (job.afterPhotos && job.afterPhotos.length > 0) {
      setTempAfterPhotos(job.afterPhotos);
    } else if (job.afterPhoto) {
      setTempAfterPhotos([job.afterPhoto, '', '', '', '']);
    } else {
      setTempAfterPhotos(['', '', '', '', '']);
    }

    if (job.afterPhotoGPS) {
      setTempAfterPhotosGPS([job.afterPhotoGPS, null, null, null, null]);
    } else {
      setTempAfterPhotosGPS([null, null, null, null, null]);
    }
    setTempKms(job.fuelKmsTravelled?.toString() || '');
    setTempNotes(job.workerNotes || '');
    // Default to 'cash' if not specified, so worker can immediately complete cleanup
    setTempPaymentMode(job.paymentMode && job.paymentMode !== 'not_selected' ? job.paymentMode : 'cash');
  };

  // Direct Camera Trigger: Immediately hides worksheet and launches camera
  const startDirectCamera = (type: 'before' | 'after' | 'missed', idx: number = 0) => {
    setActiveAfterPhotoIndex(idx);
    setCameraType(type);
    setCameraActive(true);
  };

  const handleFileSelected = async (file: File, type: 'before' | 'after', index: number = 0) => {
    if (!file || !selectedJob) return;

    try {
      if (type === 'before') {
        setIsUploadingBefore(true);
      } else {
        setIsUploadingAfter(true);
      }

      // 1. Get current GPS coordinates
      const coords = await getCurrentCoords();

      // 2. Compress image and draw official verified watermark
      const dataUrl = await compressAndWatermarkImage(file, coords);

      // 3. Process capture
      if (type === 'before') {
        const prevPhoto = tempBeforePhoto;
        setTempBeforePhoto(dataUrl);

        const res = await api.put(`/jobs/${selectedJob._id}/start`, {
          beforePhotoDataUrl: dataUrl,
          location: coords
        });

        setSelectedJob({
          ...selectedJob,
          status: 'started',
          beforePhoto: res.data?.job?.beforePhoto || dataUrl,
          beforePhotoGPS: coords
        });
        fetchJobs();
        setShowAfterPhotoPrompt(true);
      } else {
        const targetIdx = index;
        const newPhotos = [...tempAfterPhotos];
        newPhotos[targetIdx] = dataUrl;
        setTempAfterPhotos(newPhotos);

        const newGPS = [...tempAfterPhotosGPS];
        newGPS[targetIdx] = coords;
        setTempAfterPhotosGPS(newGPS);
      }
    } catch (err: any) {
      console.error('Photo processing/upload error:', err);
      alert(err.response?.data?.message || 'Photo upload failed. Please try again.');
    } finally {
      setIsUploadingBefore(false);
      setIsUploadingAfter(false);
    }
  };

  const handleCameraCapture = (dataUrl: string, coords: { lat: number; lng: number }) => {
    // 1. Immediately turn off camera so worksheet modal re-appears with photo
    setCameraActive(false);
    if (!selectedJob) return;

    // App booking: photo at the address when the customer isn't there (H9).
    if (cameraType === 'missed') {
      const jobId = selectedJob._id;
      api
        .post(`/app-worker/jobs/${jobId}/customer-not-available`, { photoDataUrl: dataUrl, location: coords })
        .then(() => {
          alert('Marked: customer not available. The office and the customer have been told.');
          setSelectedJob(null);
          fetchJobs();
        })
        .catch((err) => alert(err.response?.data?.message || 'Could not save. Please try again.'));
      return;
    }

    if (cameraType === 'before') {
      const prevPhoto = tempBeforePhoto;
      setTempBeforePhoto(dataUrl);
      setIsUploadingBefore(true);
      setShowAfterPhotoPrompt(true);

      if (!tempPaymentMode || tempPaymentMode === 'not_selected') {
        setTempPaymentMode('cash');
      }

      // Immediately show started state and photo on the worksheet
      setSelectedJob((prev: any) => prev ? ({
        ...prev,
        status: 'started',
        beforePhoto: dataUrl,
        beforePhotoGPS: coords
      }) : prev);

      // Automatically send "Start Job" PUT in background
      api.put(`/jobs/${selectedJob._id}/start`, {
        beforePhotoDataUrl: dataUrl,
        location: coords
      }).then((res) => {
        // Refresh local details
        setSelectedJob((prev: any) => prev ? ({
          ...prev,
          status: 'started',
          beforePhoto: res.data?.job?.beforePhoto || dataUrl,
          beforePhotoGPS: coords
        }) : prev);
        fetchJobs();
      }).catch((err) => {
        console.error('Failed to sync before photo in background:', err);
        // The server refused the start (for example an app booking waiting for
        // the customer to accept a new car size): undo and say why.
        if (err.response?.status === 409 || err.response?.status === 400) {
          setTempBeforePhoto(prevPhoto);
          setShowAfterPhotoPrompt(false);
          setSelectedJob((prev: any) => prev ? ({ ...prev, status: selectedJob.status, beforePhoto: selectedJob.beforePhoto }) : prev);
          alert(err.response?.data?.message || 'Could not start this job.');
        }
      }).finally(() => {
        setIsUploadingBefore(false);
      });
    } else {
      const targetIdx = activeAfterPhotoIndex !== null ? activeAfterPhotoIndex : 0;
      const newPhotos = [...tempAfterPhotos];
      newPhotos[targetIdx] = dataUrl;
      setTempAfterPhotos(newPhotos);

      const newGPS = [...tempAfterPhotosGPS];
      newGPS[targetIdx] = coords;
      setTempAfterPhotosGPS(newGPS);

      if (!tempPaymentMode || tempPaymentMode === 'not_selected') {
        setTempPaymentMode('cash');
      }

      setActiveAfterPhotoIndex(null);
    }
  };

  const triggerAfterPhotoIndexCapture = (idx: number) => {
    startDirectCamera('after', idx);
  };

  const handleCompleteWorkSheetSubmit = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!selectedJob) return;
    if (!tempBeforePhoto) {
      alert('Before photo is mandatory');
      return;
    }
    const validPhotos = tempAfterPhotos.filter(photo => !!photo && photo.trim().length > 20);
    if (validPhotos.length === 0) {
      alert('Please snap at least 1 After Cleaning Photo to complete the job.');
      return;
    }
    const paymentModeToSubmit = (!tempPaymentMode || tempPaymentMode === 'not_selected') ? 'cash' : tempPaymentMode;

    setSubmittingReport(true);
    const targetJob = selectedJob;
    const targetJobId = targetJob._id;

    try {
      // 1. Geolocation acquisition wrapped in Promise with timeout
      const getCoordsWithTimeout = (): Promise<{ lat: number; lng: number } | undefined> => {
        return new Promise((resolve) => {
          if (!('geolocation' in navigator)) {
            return resolve(undefined);
          }
          navigator.geolocation.getCurrentPosition(
            (position) => {
              resolve({
                lat: position.coords.latitude,
                lng: position.coords.longitude
              });
            },
            (error) => {
              console.warn('Geolocation unavailable / timed out:', error);
              resolve(undefined);
            },
            { timeout: 3000, maximumAge: 60000 }
          );
        });
      };

      const firstValidGPS = tempAfterPhotosGPS.find(g => g !== null);
      const coords = firstValidGPS || await getCoordsWithTimeout();

      // 2. Submit completion
      const reqs: Promise<any>[] = [
        api.put(`/jobs/${targetJobId}/complete`, {
          afterPhotoDataUrls: validPhotos,
          location: coords,
          manualFuelKms: Number(tempKms),
          workerNotes: tempNotes,
          paymentMode: paymentModeToSubmit
        })
      ];

      reqs.push(
        api.post('/payments/record', {
          jobId: targetJobId,
          invoiceNumber: targetJob.visitId || `INV-${targetJobId.slice(-6)}`,
          workerId: targetJob.workerId?._id || targetJob.workerId,
          workerName: user?.name || 'Worker',
          clientName: targetJob.clientName,
          clientPhone: targetJob.clientPhone,
          company: targetJob.company,
          amount: targetJob.price || 0,
          paymentMethod: paymentModeToSubmit === 'cash' ? 'cash' : 'upi_online',
          qrId: mappedQR?._id,
          qrName: mappedQR?.name,
          upiId: mappedQR?.upiId,
          collectedBy: 'Worker'
        }).catch(e => console.error('Worker payment record error:', e))
      );

      await Promise.all(reqs);

      // Instant UI update
      setJobs(prevJobs => prevJobs.map(j => j._id === targetJobId ? { ...j, status: 'completed' } : j));
      setSelectedJob(null);
      alert('Cleanup sheet submitted successfully! Job marked as completed.');
      fetchJobs();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Verification complete update failed');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleUpdateCompletedFuelKms = async () => {
    if (!selectedJob) return;
    try {
      const res = await api.put(`/jobs/${selectedJob._id}/fuel`, {
        fuelKmsTravelled: Number(tempKms)
      });
      alert('Fuel KMs updated successfully!');
      setSelectedJob(res.data.job);
      fetchJobs();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update fuel KMs');
    }
  };

  const triggerBeforeCapture = () => {
    startDirectCamera('before');
  };

  const triggerAfterCapture = () => {
    const emptyIndex = tempAfterPhotos.findIndex(p => !p || p.trim().length === 0);
    const targetIdx = emptyIndex !== -1 ? emptyIndex : 0;
    startDirectCamera('after', targetIdx);
  };

  const filteredJobs = jobs.filter((job) => {
    // Exclude cancelled, rejected, and postponed jobs for workers
    if (job.status === 'cancelled' || job.status === 'rejected' || job.status === 'postponed') {
      return false;
    }

    // 1. Status Filter
    if (activeFilter !== 'all' && job.status !== activeFilter) {
      return false;
    }

    // 2. Date Filter (Only today, or tomorrow if after 8 PM)
    const todayStr = getTodayString();
    const tomorrowStr = getTomorrowString();
    const currentHour = new Date().getHours();
    const showTomorrow = currentHour >= 20; // 8 PM local time

    if (showTomorrow) {
      if (job.date !== todayStr && job.date !== tomorrowStr) {
        return false;
      }
    } else {
      if (job.date !== todayStr) {
        return false;
      }
    }
    
    if (filterDate && job.date && job.date !== filterDate) {
      return false;
    }

    // 3. Search Query Filter (Job Title or Client Name)
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchTitle = job.title?.toLowerCase().includes(q);
      const matchClient = job.clientName?.toLowerCase().includes(q);
      if (!matchTitle && !matchClient) {
        return false;
      }
    }

    return true;
  }).sort((a, b) => {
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

    return getJobStartTimeMinutes(a.timeSlot) - getJobStartTimeMinutes(b.timeSlot);
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-20 text-slate-800 dark:text-slate-100 transition-colors duration-300 overflow-hidden relative">
      
      {/* Background blobs */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none select-none z-0">
        <div className="absolute top-10 left-10 h-[250px] w-[250px] rounded-full bg-amber-400/10 blur-[80px]" />
        <div className="absolute bottom-20 right-10 h-[300px] w-[300px] rounded-full bg-teal-400/10 blur-[80px]" />
      </div>

      {/* Main Grid Container */}
      <main className="px-3 sm:px-6 lg:px-8 py-5 pt-20 sm:pt-24 max-w-7xl mx-auto space-y-4 sm:space-y-6 z-10 relative">
        
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          
          {/* Left Columns: Tabs and jobs list */}
          <div className="lg:col-span-2 space-y-4 sm:space-y-6">
            
            {/* Filter Tabs & Search Bar */}
            <div className="space-y-3 sm:space-y-4">
              <div className="flex space-x-1.5 rounded-xl bg-slate-200/50 dark:bg-slate-900/50 p-1 border border-slate-200/20 overflow-x-auto no-scrollbar">
                {['all', 'pending', 'accepted', 'started', 'completed'].map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setActiveFilter(filter as any)}
                    className={`flex-1 min-w-[70px] whitespace-nowrap rounded-lg py-2 px-2 text-[10px] font-bold uppercase tracking-wider transition-all ${
                      activeFilter === filter
                        ? 'bg-gradient-to-r from-secondary to-blue-500 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-350'
                    }`}
                  >
                    {filter === 'started' ? 'In Progress' : filter}
                  </button>
                ))}
              </div>

              {/* Search and Date Filters bar */}
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white/40 dark:bg-slate-900/40 backdrop-blur-md p-3 sm:p-4 rounded-2xl border border-slate-100 dark:border-slate-800/80 shadow-sm text-xs">
                <div className="flex items-center gap-3 w-full sm:w-auto flex-1">
                  {/* Job/Client Search */}
                  <div className="relative w-full sm:min-w-[200px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search jobs, clients..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="rounded-lg border border-slate-205 dark:border-slate-800 bg-white/70 dark:bg-slate-950/70 pl-9 pr-3 py-2 outline-none focus:border-secondary w-full text-xs font-semibold"
                    />
                  </div>
                </div>

                {/* Single Date Selector */}
                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                  <span className="text-[10px] font-bold text-slate-455 dark:text-slate-400 uppercase tracking-wider flex items-center space-x-1.5 shrink-0">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" />
                    <span>Clean Date:</span>
                  </span>
                  <input
                    type="date"
                    min={getTodayString()}
                    max={new Date().getHours() >= 20 ? getTomorrowString() : getTodayString()}
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="text-xs font-semibold rounded-lg border border-slate-205 dark:border-slate-805 bg-white/70 dark:bg-slate-950/70 p-2 outline-none focus:border-secondary dark:color-scheme-dark"
                  />
                  {filterDate && (
                    <button
                      onClick={() => setFilterDate('')}
                      className="text-xs text-danger font-semibold hover:underline px-2 cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* MATERIAL REQUEST BANNER / QUICK ACTION */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 dark:from-amber-500/15 dark:via-orange-500/15 dark:to-amber-500/10 border border-amber-500/30 p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center space-x-3">
                <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-md shadow-amber-500/25 shrink-0">
                  <Package className="h-5 w-5 sm:h-6 sm:w-6" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-md">
                      📦 Material Request
                    </span>
                    <span className="text-[9px] font-bold text-slate-400">Chemicals & Tools</span>
                  </div>
                  <h3 className="font-extrabold text-xs sm:text-sm text-slate-850 dark:text-white mt-0.5">
                    Need Cleaning Supplies or Materials?
                  </h3>
                  <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 leading-tight">
                    Running low on shampoo, microfiber cloths, brushes, or gloves? Request materials directly.
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2 w-full sm:w-auto shrink-0 pt-0.5 sm:pt-0">
                <button
                  type="button"
                  onClick={() => setMaterialModalOpen(true)}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-extrabold text-xs shadow-md shadow-amber-500/20 transition-all active:scale-95 cursor-pointer"
                >
                  <Package className="h-4 w-4" />
                  <span>+ Request Material</span>
                </button>
                <Link
                  to="/worker/materials"
                  className="px-3 py-2.5 rounded-xl border border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-extrabold transition-colors whitespace-nowrap"
                  title="View Material History"
                >
                  History →
                </Link>
              </div>
            </div>

            {/* Jobs Dashboard Container */}
            <div className="glass-card p-3 sm:p-6">
              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="animate-shimmer h-36 md:h-12 w-full rounded-2xl md:rounded-lg" />
                  ))}
                </div>
              ) : filteredJobs.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm border border-dashed border-slate-200 dark:border-slate-800 rounded-custom">
                  No cleaning jobs found under this status.
                </div>
              ) : (
                <>
                  {/* MOBILE PHONE VIEW (< md): Modern, Touch-Friendly Job Cards */}
                  <div className="block md:hidden space-y-3.5">
                    {filteredJobs.map((job) => {
                      const isCompleted = job.status === 'completed';
                      const isStarted = job.status === 'started';
                      const isCancelled = job.status === 'cancelled' || job.status === 'rejected';
                      const isPending = job.status === 'pending';

                      return (
                        <div
                          key={job._id}
                          onClick={() => openWorkSheet(job)}
                          className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800/80 shadow-sm hover:shadow-md transition-all active:scale-[0.99] cursor-pointer space-y-3 relative overflow-hidden"
                        >
                          {/* Accent status indicator bar */}
                          <div className={`absolute top-0 left-0 right-0 h-1 ${
                            isCompleted ? 'bg-emerald-500' :
                            isStarted ? 'bg-secondary animate-pulse' :
                            isCancelled ? 'bg-rose-500' :
                            'bg-amber-500'
                          }`} />

                          {/* Top Row: Company Pill & Status Badge */}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="inline-block text-[10px] font-black bg-secondary/15 text-secondary px-2.5 py-0.5 rounded-md uppercase tracking-wider">
                              {job.company}
                            </span>
                            <span className={`rounded-full px-2.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 ${
                              isCompleted ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                              isStarted ? 'bg-secondary/15 text-secondary' :
                              isCancelled ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' :
                              'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            }`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${
                                isCompleted ? 'bg-emerald-500' :
                                isStarted ? 'bg-secondary animate-ping' :
                                isCancelled ? 'bg-rose-500' :
                                'bg-amber-500'
                              }`} />
                              <span>{isStarted ? 'In Progress' : job.status}</span>
                            </span>
                          </div>

                          {/* Job Title */}
                          <div>
                            <h4 className="font-extrabold text-sm text-slate-850 dark:text-white leading-snug">
                              {job.title}
                            </h4>
                          </div>

                          {/* Schedule & Price Box */}
                          <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800/60">
                            {/* Date & Time */}
                            <div className="space-y-1">
                              <div className="flex items-center space-x-1.5 text-slate-700 dark:text-slate-200">
                                <Calendar className="h-3.5 w-3.5 text-secondary shrink-0" />
                                <span className="font-bold text-xs">{job.date || 'Today'}</span>
                              </div>
                              <div className="flex items-center space-x-1.5 text-slate-400">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span className="text-[10px] font-bold uppercase tracking-wider">{job.timeSlot || 'Anytime'}</span>
                              </div>
                            </div>

                            {/* Amount & Payment */}
                            <div className="text-right flex flex-col justify-center items-end">
                              <div className="font-extrabold text-emerald-500 dark:text-emerald-450 text-sm sm:text-base">
                                {job.price !== undefined ? `₹${job.price}` : '—'}
                              </div>
                              <div className="mt-0.5">
                                {getPaymentBadge(job.paymentStatus, job.paymentMode)}
                              </div>
                            </div>
                          </div>

                          {/* Client Row with 1-Tap Direct Call */}
                          <div className="flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/40 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800/60">
                            <div className="min-w-0 pr-2">
                              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Client</span>
                              <span className="font-bold text-xs text-slate-800 dark:text-slate-200 truncate block">
                                {job.clientName || 'Valued Client'}
                              </span>
                            </div>
                            {job.clientPhone ? (
                              <a
                                href={`tel:${job.clientPhone}`}
                                onClick={(e) => e.stopPropagation()}
                                className="shrink-0 inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-xs border border-emerald-500/30 transition-all active:scale-95"
                              >
                                <Phone className="h-3 w-3" />
                                <span>Call</span>
                              </a>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-medium">No Phone</span>
                            )}
                          </div>

                          {/* Address & GPS */}
                          <div className="space-y-1 text-xs">
                            <a
                              href={getJobMapUrl(job)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => openJobLocationInMaps(job, e)}
                              className="flex items-start gap-1.5 text-slate-650 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 group cursor-pointer"
                              title="Click to open in Google Maps"
                            >
                              <MapPin className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5 group-hover:scale-110 transition-transform" />
                              <p className="line-clamp-2 text-xs font-medium leading-relaxed group-hover:underline">
                                {job.address}
                              </p>
                            </a>
                            {job.locationName && (
                              <div className="pl-5 text-[10px] font-bold text-violet-500 dark:text-violet-400 truncate">
                                <a
                                  href={getJobMapUrl(job)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => openJobLocationInMaps(job, e)}
                                  className="hover:underline flex items-center gap-1 cursor-pointer"
                                  title="Open location in Google Maps"
                                >
                                  <span>GPS / Landmark: {job.locationName}</span>
                                  <Navigation className="h-2.5 w-2.5 inline" />
                                </a>
                              </div>
                            )}
                          </div>

                          {/* Touch-Friendly Action Buttons */}
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                            <a
                              href={getJobMapUrl(job)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => openJobLocationInMaps(job, e)}
                              className="flex-1 py-2.5 px-3 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors shadow-xs cursor-pointer active:scale-95"
                              title="Open directly in Google Maps"
                            >
                              <Navigation className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 fill-blue-600 dark:fill-blue-400" />
                              <span>Google Maps</span>
                            </a>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openWorkSheet(job);
                              }}
                              className="flex-[2] py-2.5 px-3 rounded-xl bg-gradient-to-r from-secondary to-blue-600 hover:from-secondary/90 hover:to-blue-600/90 text-white text-xs font-extrabold flex items-center justify-center space-x-1.5 shadow-md shadow-secondary/20 transition-all active:scale-95 cursor-pointer"
                            >
                              <ClipboardList className="h-3.5 w-3.5" />
                              <span>
                                {isPending ? 'Review & Accept' :
                                 isStarted ? 'Continue Clean' :
                                 isCompleted ? 'View Work Sheet' :
                                 'Work Sheet'}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP VIEW (>= md): Classic Clean Table */}
                  <div className="hidden md:block overflow-x-auto border border-slate-100 dark:border-slate-800/80 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-55 dark:bg-slate-900/50 text-[10px] font-bold text-slate-450 uppercase tracking-widest border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className="px-6 py-4">Job Details</th>
                          <th className="px-6 py-4">Client Info</th>
                          <th className="px-6 py-4">Clean Date & Time</th>
                          <th className="px-6 py-4">Amount</th>
                          <th className="px-6 py-4">Address / Location</th>
                          <th className="px-6 py-4 text-center">Status</th>
                          <th className="px-6 py-4 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-855">
                        {filteredJobs.map((job) => (
                          <tr
                            key={job._id}
                            onClick={() => openWorkSheet(job)}
                            className="hover:bg-slate-55/30 dark:hover:bg-slate-900/30 transition-colors cursor-pointer"
                          >
                            {/* Job Details */}
                            <td className="px-6 py-5">
                              <div className="space-y-2">
                                <span className="block font-bold text-slate-850 dark:text-white text-sm">{job.title}</span>
                                
                                <div className="flex flex-col gap-1.5 items-start">
                                  <span className="inline-block text-[9px] font-extrabold bg-secondary/15 text-secondary px-2.5 py-0.5 rounded uppercase tracking-wider">
                                    {job.company}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="px-6 py-5">
                              <div className="space-y-1">
                                <span className="block font-semibold text-slate-750 dark:text-slate-205">{job.clientName}</span>
                                {job.clientPhone ? (
                                  <a
                                    href={`tel:${job.clientPhone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="block text-[10px] text-secondary hover:underline font-bold mt-0.5 inline-flex items-center space-x-0.5"
                                  >
                                    <Phone className="h-2.5 w-2.5 inline" />
                                    <span>{job.clientPhone}</span>
                                  </a>
                                ) : (
                                  <span className="block text-[10px] text-slate-400 mt-0.5">—</span>
                                )}
                              </div>
                            </td>

                            {/* Clean Date & Time */}
                            <td className="px-6 py-5 font-medium whitespace-nowrap">
                              <div className="space-y-2">
                                <div className="flex items-center space-x-1.5 text-slate-700 dark:text-slate-200">
                                  <Calendar className="h-3.5 w-3.5 text-secondary" />
                                  <span className="font-bold text-xs">{job.date || 'N/A'}</span>
                                </div>
                                <div className="flex items-center space-x-1.5 text-slate-400">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span className="text-[10px] font-bold uppercase tracking-wider">{job.timeSlot || 'N/A'}</span>
                                </div>
                              </div>
                            </td>

                            {/* Amount & Payment Status */}
                            <td className="px-6 py-5 whitespace-nowrap text-left">
                              <div className="font-extrabold text-emerald-500 dark:text-emerald-450 text-sm">
                                {job.price !== undefined ? `₹${job.price}` : '—'}
                              </div>
                              <div className="mt-1">
                                {getPaymentBadge(job.paymentStatus, job.paymentMode)}
                              </div>
                            </td>

                            {/* Address / Location */}
                            <td className="px-6 py-5 max-w-[200px]">
                              <div className="space-y-1">
                                <a
                                  href={getJobMapUrl(job)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => openJobLocationInMaps(job, e)}
                                  className="block text-slate-650 dark:text-slate-300 hover:text-secondary dark:hover:text-secondary hover:underline truncate font-medium"
                                  title="Click to view on Google Maps"
                                >
                                  📍 {job.address}
                                </a>
                                {job.locationName && (
                                  job.locationName.startsWith('http://') || job.locationName.startsWith('https://') ? (
                                    <a
                                      href={job.locationName}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => openJobLocationInMaps(job, e)}
                                      className="block text-[10px] font-bold text-violet-500 hover:text-violet-750 dark:hover:text-violet-400 hover:underline truncate"
                                      title="Click to open link"
                                    >
                                      GPS Link: {job.locationName}
                                    </a>
                                  ) : (
                                    <span className="block text-[10px] font-bold text-violet-500 truncate" title={job.locationName}>
                                      GPS: {job.locationName}
                                    </span>
                                  )
                                )}
                              </div>
                            </td>

                            {/* Status */}
                            <td className="px-6 py-5 text-center">
                              <span className={`rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                                job.status === 'completed' ? 'bg-success/15 text-success' :
                                job.status === 'started' ? 'bg-secondary/15 text-secondary' :
                                job.status === 'cancelled' ? 'bg-danger/15 text-danger' :
                                'bg-warning/15 text-warning'
                              }`}>
                                {job.status}
                              </span>
                            </td>

                            {/* Action */}
                            <td className="px-6 py-5 text-center">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openWorkSheet(job);
                                }}
                                className="rounded-lg bg-secondary text-white font-bold text-[10px] px-3 py-1.5 uppercase hover:bg-secondary/90 transition-colors shadow-sm"
                              >
                                Work Sheet
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Column: Instructions Sidebar */}
          <div className="hidden lg:block lg:col-span-1 space-y-6">
            {/* Quick Material Request Widget */}
            <div className="glass-card p-5 space-y-3 border-amber-500/25 bg-gradient-to-br from-amber-500/5 to-orange-500/5">
              <div className="flex items-center space-x-2 text-amber-500">
                <Package className="h-5 w-5" />
                <h3 className="font-extrabold text-xs uppercase tracking-wider">Need Materials?</h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Running low on shampoo, microfiber cloths, brushes, or gloves? Request materials directly.
              </p>
              <button
                type="button"
                onClick={() => setMaterialModalOpen(true)}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-extrabold text-xs shadow-md shadow-amber-500/20 transition-all active:scale-95 cursor-pointer flex items-center justify-center space-x-2"
              >
                <Package className="h-4 w-4" />
                <span>+ Request Material</span>
              </button>
            </div>

            <div className="glass-card p-6 space-y-4">
              <div className="flex items-center space-x-2 text-secondary">
                <ClipboardList className="h-5 w-5" />
                <h3 className="font-bold text-xs uppercase tracking-wider">How to Log Cleanup Work</h3>
              </div>
              <ul className="space-y-3 text-xs text-slate-500 dark:text-slate-400 list-disc pl-4 leading-relaxed">
                <li>Click on any Cleanup card to open its detailed **Work Sheet**.</li>
                <li>Tap the **Before Photo** box to capture the client site condition before cleaning.</li>
                <li>When the clean is complete, tap the **After Photo** box to snap the final verified clean condition.</li>
                <li>Enter the travel mileage and cleaning notes, and click **Submit Work Sheet**.</li>
              </ul>
            </div>
          </div>

        </div>

      </main>

      {/* FULL-WIDTH INTERACTIVE CLEANUP WORK SHEET DRAWER MODAL (Hides automatically when camera is active) */}
      {selectedJob && !cameraActive && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-3 sm:p-4 pt-10 sm:pt-12 pb-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedJob(null);
          }}
        >
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[86vh] sm:max-h-[86vh]">
            
            {/* Modal Header with Back Button */}
            <div className="flex items-center justify-between px-3.5 py-3 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
              <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1 mr-2">
                <button
                  type="button"
                  onClick={() => setSelectedJob(null)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-extrabold text-xs transition-all active:scale-95 cursor-pointer border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
                  title="Go Back"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back</span>
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold text-secondary uppercase tracking-widest block">Job Work Sheet</span>
                    <span className={`rounded-full px-2 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
                      selectedJob.status === 'completed' ? 'bg-success/15 text-success' :
                      selectedJob.status === 'started' ? 'bg-secondary/15 text-secondary' :
                      'bg-warning/15 text-warning'
                    }`}>
                      {selectedJob.status}
                    </span>
                    {getPaymentBadge(
                      (tempPaymentMode === 'cash' || tempPaymentMode === 'upi_online' || selectedJob.paymentStatus === 'received') ? 'received' : (selectedJob.paymentStatus || 'pending'),
                      tempPaymentMode !== 'not_selected' ? tempPaymentMode : selectedJob.paymentMode
                    )}
                  </div>
                  <h3 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-white mt-0.5 truncate">{selectedJob.title}</h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="text-slate-400 hover:text-slate-650 dark:hover:text-white rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleCompleteWorkSheetSubmit} className="p-3.5 sm:p-6 overflow-y-auto space-y-4 sm:space-y-6 flex-1 text-xs">
              
              {selectedJob.adminCompleted && (
                <div className="bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 font-extrabold rounded-2xl p-3.5 text-center text-[10px]">
                  ⚠️ This job has already been completed by Admin.
                </div>
              )}
              
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-955 p-4 border border-slate-150/40 dark:border-slate-850/40 space-y-2 text-left">
                {selectedJob.price !== undefined && (
                  <div className="pb-1.5 mb-1.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Collect from Client:</span>
                    <span className="font-black text-emerald-500 dark:text-emerald-450 text-sm bg-emerald-500/10 px-2 py-0.5 rounded">₹{selectedJob.price}</span>
                  </div>
                )}
                <div className="pb-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5 pt-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                        📍 Client Address & Location:
                      </span>
                      <a
                        href={getJobMapUrl(selectedJob)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => openJobLocationInMaps(selectedJob, e)}
                        className="font-bold text-slate-800 dark:text-slate-100 text-xs sm:text-sm leading-snug break-words hover:text-blue-600 dark:hover:text-blue-400 hover:underline block cursor-pointer"
                        title="Click to open location in Google Maps"
                      >
                        {selectedJob.address && !selectedJob.address.startsWith('http')
                          ? selectedJob.address
                          : selectedJob.locationName && !selectedJob.locationName.startsWith('http')
                          ? selectedJob.locationName
                          : 'Location provided in GPS link below'}
                      </a>
                      
                      {/* Landmark or GPS notes if separate */}
                      {selectedJob.locationName &&
                        !selectedJob.locationName.startsWith('http') &&
                        selectedJob.locationName !== selectedJob.address && (
                          <a
                            href={getJobMapUrl(selectedJob)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => openJobLocationInMaps(selectedJob, e)}
                            className="mt-1.5 text-[11px] font-bold text-violet-600 dark:text-violet-400 bg-violet-500/10 hover:bg-violet-500/20 px-2 py-1 rounded-lg inline-flex items-center space-x-1 cursor-pointer"
                            title="Open landmark in Google Maps"
                          >
                            <span>🏛️ Landmark:</span>
                            <span>{selectedJob.locationName}</span>
                          </a>
                        )}
                    </div>

                    {/* Copy Address Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const textToCopy = selectedJob.address || selectedJob.locationName || '';
                        navigator.clipboard?.writeText(textToCopy);
                        alert('Address copied to clipboard!');
                      }}
                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors shrink-0 cursor-pointer shadow-2xs"
                      title="Copy Address"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  </div>

                  {/* PROMINENT GOOGLE MAPS NAVIGATION BUTTON */}
                  <a
                    href={getJobMapUrl(selectedJob)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => openJobLocationInMaps(selectedJob, e)}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-blue-500/25 flex items-center justify-center space-x-2 transition-all active:scale-95 cursor-pointer"
                    title="Open directly in Google Maps application"
                  >
                    <Navigation className="h-4 w-4 fill-white text-white" />
                    <span>Open in Google Maps</span>
                  </a>
                </div>
                <div>
                  👤 Client: <span className="font-semibold text-slate-700 dark:text-slate-250">{selectedJob.clientName}</span>{' '}
                  {selectedJob.clientPhone && (
                    <a
                      href={`tel:${selectedJob.clientPhone}`}
                      className="text-secondary hover:underline font-bold inline-flex items-center space-x-0.5 ml-1"
                    >
                      <Phone className="h-3 w-3 inline" />
                      <span>({selectedJob.clientPhone})</span>
                    </a>
                  )}
                </div>
                {selectedJob.description && <div>📝 Client Instructions: <span className="text-slate-455">{selectedJob.description}</span></div>}

                {/* Quick Material Request reminder inside job */}
                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between">
                  <span className="text-[10px] text-slate-400 font-semibold">Running low on supplies or chemicals?</span>
                  <button
                    type="button"
                    onClick={() => setMaterialModalOpen(true)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-extrabold text-[10px] border border-amber-500/30 active:scale-95 transition-all cursor-pointer"
                  >
                    <Package className="h-3 w-3" />
                    <span>+ Request Material</span>
                  </button>
                </div>
              </div>

                {selectedJob.source === 'app' && selectedJob.app && (
                  <AppJobPanel
                    job={selectedJob}
                    onTakeMissedPhoto={() => startDirectCamera('missed')}
                    onChanged={(job) => {
                      if (job) setSelectedJob((prev: any) => (prev ? { ...prev, ...job, workerId: prev.workerId } : prev));
                      fetchJobs();
                    }}
                  />
                )}

                {/* Before Photo Box */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest text-left">
                    Step 1: Before Cleaning Photo (Arrival Photo) *
                  </span>
                  {tempBeforePhoto && (
                    <span className="text-[10px] text-emerald-500 font-bold flex items-center space-x-1">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Uploaded</span>
                    </span>
                  )}
                </div>

                {selectedJob.status === 'pending' ? (
                  <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 space-y-3 text-center max-w-sm mx-auto shadow-inner">
                    <span className="block text-xs font-bold text-amber-600 dark:text-amber-400">🧹 New Job Assigned</span>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Take Arrival/Before Photo or accept the job to start work:
                    </p>
                    <div className="flex gap-2 justify-center">
                      <button
                        type="button"
                        onClick={() => startDirectCamera('before')}
                        className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 text-white rounded-xl text-xs font-black shadow flex items-center space-x-1.5 active:scale-95 transition-all cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>📸 Take Before Photo & Start</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.put(`/jobs/${selectedJob._id}/accept`);
                            setSelectedJob({ ...selectedJob, status: 'accepted' });
                            window.dispatchEvent(new CustomEvent('socket-update', { detail: { type: 'JOB_ACCEPTED', jobId: selectedJob._id } }));
                            fetchJobs();
                            alert('Job accepted! You can now take the arrival photo to start work.');
                          } catch (err) {
                            console.error('Accept job error:', err);
                          }
                        }}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer"
                      >
                        ✓ Accept Only
                      </button>
                    </div>
                  </div>
                ) : tempBeforePhoto ? (
                  <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow max-w-sm mx-auto group">
                    <img src={tempBeforePhoto} alt="Before snap" className="w-full h-full object-cover" />
                    {selectedJob.beforePhotoGPS?.lat && (
                      <div className="absolute bottom-2 left-2 bg-slate-900/85 backdrop-blur-sm rounded-lg px-2 py-0.5 border border-slate-700/50 flex items-center">
                        <GPSAddress lat={selectedJob.beforePhotoGPS.lat} lng={selectedJob.beforePhotoGPS.lng} className="text-white/90 max-w-[110px]" />
                      </div>
                    )}
                    {selectedJob.status === 'started' && (
                      <button
                        type="button"
                        onClick={() => startDirectCamera('before')}
                        className="absolute top-2 right-2 rounded-xl bg-slate-900/80 hover:bg-slate-900 text-white text-[10px] font-bold px-2.5 py-1 backdrop-blur shadow flex items-center space-x-1 cursor-pointer transition-transform active:scale-95"
                        title="Retake Arrival Photo"
                      >
                        <Camera className="h-3 w-3 text-amber-400" />
                        <span>Retake Photo</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isUploadingBefore}
                    onClick={() => startDirectCamera('before')}
                    className="w-full aspect-video rounded-2xl border-2 border-dashed border-emerald-500/40 bg-emerald-500/5 hover:bg-emerald-500/10 dark:bg-emerald-950/20 flex flex-col items-center justify-center space-y-2 max-w-sm mx-auto cursor-pointer transition-all active:scale-98 shadow-sm group"
                  >
                    {isUploadingBefore ? (
                      <div className="flex flex-col items-center space-y-2">
                        <Loader2 className="h-8 w-8 text-emerald-500 animate-spin" />
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          Uploading Before Photo...
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="h-12 w-12 rounded-full bg-emerald-500/15 flex items-center justify-center group-hover:scale-110 transition-transform">
                          <Camera className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <div className="text-center">
                          <span className="block text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                            📸 Click Before Photo
                          </span>
                          <span className="block text-[10px] text-slate-400 mt-0.5">
                            Open camera to capture live arrival photo
                          </span>
                        </div>
                      </>
                    )}
                  </button>
                )}

                {/* Sequential Step Guide: Prompt worker right after Before Photo is captured */}
                {tempBeforePhoto && selectedJob.status !== 'completed' && (
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-violet-600/15 via-indigo-600/10 to-violet-600/15 border-2 border-violet-500/40 text-left space-y-2.5 max-w-sm mx-auto shadow-md animate-scale-up">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-violet-700 dark:text-violet-300 flex items-center space-x-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-violet-500 animate-ping" />
                        <span>Step 2: After Photo Active</span>
                      </span>
                      <span className="text-[10px] bg-violet-500/20 text-violet-600 dark:text-violet-300 px-2.5 py-0.5 rounded-full font-extrabold uppercase">
                        Next Action
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold leading-relaxed">
                      Before Photo saved. Once cleaning is completed, capture the <strong className="text-violet-600 dark:text-violet-400">After Photo</strong>:
                    </p>
                    <button
                      type="button"
                      onClick={() => startDirectCamera('after', 0)}
                      className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-violet-700 hover:from-violet-700 hover:to-indigo-800 text-white font-black text-xs sm:text-sm shadow-lg shadow-violet-500/30 flex items-center justify-center space-x-2 transition-transform active:scale-95 cursor-pointer ring-2 ring-violet-400/50"
                    >
                      <Camera className="h-4.5 w-4.5" />
                      <span>📸 Step 2: Click After Photo</span>
                    </button>
                  </div>
                )}
              </div>

              {/* After Photos (5 Distinct Slots) */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest text-left">
                    Step 2: After Cleaning Photos (At least 1 required) *
                  </span>
                  <button
                    type="button"
                    disabled={!tempBeforePhoto || isUploadingAfter || selectedJob.status === 'completed'}
                    onClick={() => startDirectCamera('after', 0)}
                    className="text-[10px] text-violet-600 dark:text-violet-400 font-bold hover:underline flex items-center space-x-1 cursor-pointer disabled:opacity-40"
                  >
                    <Camera className="h-3 w-3" />
                    <span>+ Take Photo</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[0, 1, 2, 3, 4].map((idx) => {
                    const photoUrl = tempAfterPhotos[idx];
                    const gps = tempAfterPhotosGPS[idx];
                    return (
                      <div key={idx} className="flex flex-col items-center space-y-1.5">
                        {photoUrl ? (
                          <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow bg-slate-50">
                            <img src={photoUrl} alt={`After ${idx+1}`} className="w-full h-full object-cover" />
                            {gps?.lat && (
                              <div className="absolute bottom-1 left-1 bg-slate-900/85 backdrop-blur-sm rounded px-1.5 py-0.5 border border-slate-700/50">
                                <span className="text-[7px] text-white/80">📍 Logged</span>
                              </div>
                            )}
                            {selectedJob.status === 'started' && (
                              <button
                                type="button"
                                onClick={() => startDirectCamera('after', idx)}
                                className="absolute bottom-1.5 right-1.5 rounded-full bg-violet-600 text-white p-1 shadow hover:bg-violet-700 transition-colors cursor-pointer"
                                title="Retake After Photo"
                              >
                                <Camera className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!tempBeforePhoto || selectedJob.status === 'completed' || isUploadingAfter}
                            onClick={() => startDirectCamera('after', idx)}
                            className="w-full aspect-video rounded-xl border-2 border-dashed border-slate-205 dark:border-slate-850 bg-slate-50/50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-950 flex flex-col items-center justify-center space-y-1 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all active:scale-95"
                          >
                            <Camera className="h-4 w-4 text-slate-400" />
                            <span className="text-[8px] font-bold text-slate-400 uppercase">
                              {idx === 0 ? '📸 Photo 1 (Main)' : `Photo ${idx + 1}`}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Instant Submit Card: Automatically shows up immediately after After Photo is uploaded */}
                {tempAfterPhotos.some(p => !!p && p.trim().length > 20) && selectedJob.status !== 'completed' && (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-600/15 via-teal-600/10 to-emerald-600/15 border-2 border-emerald-500 text-center space-y-3 max-w-sm mx-auto shadow-xl animate-scale-up">
                    <div className="flex items-center justify-center space-x-2 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-5 w-5" />
                      <span className="text-xs font-black uppercase tracking-wider">Both Photos Ready! (Ready to Submit)</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                      Before and After photos captured. Verify payment method and submit cleanup:
                    </p>

                    {/* Quick Payment mode toggle */}
                    <div className="grid grid-cols-2 gap-2 pt-0.5 pb-0.5">
                      <button
                        type="button"
                        onClick={() => setTempPaymentMode('cash')}
                        className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                          tempPaymentMode === 'cash'
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-md scale-102 ring-2 ring-emerald-400/40'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        💵 Cash Received
                      </button>
                      <button
                        type="button"
                        onClick={() => setTempPaymentMode('upi_online')}
                        className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                          tempPaymentMode === 'upi_online'
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-md scale-102 ring-2 ring-indigo-400/40'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        📱 UPI / QR Online
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCompleteWorkSheetSubmit()}
                      disabled={submittingReport}
                      className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl py-3.5 text-xs sm:text-sm font-black shadow-xl shadow-emerald-600/30 transition-transform active:scale-95 cursor-pointer flex items-center justify-center space-x-2 ring-2 ring-emerald-400/40"
                    >
                      {submittingReport ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Submitting Completed Work...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4.5 w-4.5" />
                          <span>✓ Submit Completed Job</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Form Input fields (Visible only when in started/pending state for modifications) */}
              {selectedJob.status !== 'completed' && selectedJob.status !== 'cancelled' && selectedJob.status !== 'missed' ? (
                <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                  

                  {/* Payment Details Section (Same as Admin) */}
                  <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3 text-left">
                    <div className="flex justify-between items-center">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Payment Method *</span>
                      {getPaymentBadge(
                        (tempPaymentMode === 'cash' || tempPaymentMode === 'upi_online') ? 'received' : 'pending',
                        tempPaymentMode
                      )}
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-955/40 border border-slate-200 dark:border-slate-800/80 p-3 rounded-2xl">
                      <label className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider mb-1.5">Select Payment Method</label>
                      <select
                        value={tempPaymentMode}
                        onChange={(e) => setTempPaymentMode(e.target.value as any)}
                        disabled={!tempBeforePhoto}
                        className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 outline-none focus:border-secondary text-slate-800 dark:text-white shadow-sm cursor-pointer disabled:opacity-40"
                      >
                        <option value="not_selected">Select Payment Method / Not Selected...</option>
                        <option value="cash">💵 Cash Payment</option>
                        <option value="upi_online">📱 UPI / Online Payment (Scan QR)</option>
                      </select>
                    </div>
                  </div>

                  {/* AUTOMATIC DISPLAY OF MAPPED QR CODE WHEN UPI / ONLINE IS SELECTED */}
                  {tempPaymentMode === 'upi_online' && (
                    <div className="p-4 bg-gradient-to-b from-slate-900 to-slate-950 text-white rounded-2xl border-2 border-emerald-500/50 shadow-2xl text-center space-y-3 animate-fade-in">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                        <span className="text-[10px] font-black uppercase text-emerald-400 tracking-wider flex items-center space-x-1">
                          <QrCode className="h-3.5 w-3.5 inline mr-1" />
                          <span>{selectedJob.company} Payment QR Code</span>
                        </span>
                        <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 text-[9px] font-extrabold rounded-full uppercase">
                          Official Corporate QR
                        </span>
                      </div>

                      {loadingQR ? (
                        <div className="p-6 text-xs text-slate-400 font-bold">Loading company payment QR code...</div>
                      ) : mappedQR && mappedQR.qrImage ? (
                        <div className="space-y-3">
                          <div className="p-3 bg-white rounded-2xl inline-block border-4 border-emerald-500/30 shadow-inner">
                            <img
                              src={mappedQR.qrImage}
                              alt={mappedQR.name}
                              className="h-44 w-44 sm:h-56 sm:w-56 object-contain mx-auto"
                            />
                          </div>

                          <div className="space-y-1.5 text-xs">
                            <div className="text-slate-300 font-medium">Account Holder: <span className="font-extrabold text-white">{mappedQR.accountHolder}</span></div>
                            <div className="flex items-center justify-center space-x-2 bg-slate-800/80 py-1.5 px-3 rounded-xl max-w-xs mx-auto border border-slate-700">
                              <span className="font-mono text-emerald-400 font-extrabold text-xs">{mappedQR.upiId}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(mappedQR.upiId);
                                  alert('UPI ID copied to clipboard!');
                                }}
                                className="text-[10px] bg-emerald-500 text-white px-2 py-0.5 rounded font-bold hover:bg-emerald-600 cursor-pointer inline-flex items-center space-x-1"
                              >
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </button>
                            </div>
                            <div className="text-[10px] text-slate-400 font-semibold">{mappedQR.bankName}</div>
                          </div>

                          {selectedJob.price !== undefined && (
                            <div className="bg-emerald-500/20 border border-emerald-500/40 p-2.5 rounded-xl text-center shadow-inner">
                              <span className="block text-[9px] uppercase font-extrabold text-emerald-400 tracking-wider">Amount to Pay</span>
                              <span className="text-xl font-black text-white">₹{selectedJob.price}</span>
                            </div>
                          )}

                          <p className="text-[10px] text-slate-300 font-semibold leading-tight pt-1 bg-slate-800/50 p-2 rounded-xl border border-slate-800">
                            📲 Ask customer to scan this QR code with Google Pay, PhonePe, or Paytm app to pay ₹{selectedJob.price}.
                          </p>
                        </div>
                      ) : (
                        <div className="p-4 text-xs text-rose-400 font-bold">No active QR code configured for {selectedJob.company}. Contact Admin.</div>
                      )}
                    </div>
                  )}

                  {/* Remarks input */}
                  <div>
                    <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1.5">Cleanup Notes / Remarks</label>
                    <textarea
                      rows={2}
                      value={tempNotes}
                      disabled={!tempBeforePhoto}
                      onChange={(e) => setEditNotesState(e.target.value)}
                      placeholder="Describe what you cleaned..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-955 p-3 outline-none focus:border-secondary resize-none disabled:opacity-40"
                    />
                  </div>

                  {/* Submission */}
                  <button
                    type="submit"
                    disabled={!tempBeforePhoto || !tempAfterPhotos.some(p => !!p && p.trim().length > 20) || submittingReport}
                    className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-custom py-3.5 text-xs font-bold shadow-lg shadow-emerald-600/20 transition-transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center space-x-2"
                  >
                    {submittingReport ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Submitting Work & Photos...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Submit Completed Cleanup</span>
                      </>
                    )}
                  </button>

                  {/* Worker Option to Cancel Job with Mandatory Reason (not for app bookings, H8) */}
                  {selectedJob.source !== 'app' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelTargetJob(selectedJob);
                      setCancelActionType('cancel');
                      setCancelRemarks('');
                      setCancelError('');
                      setSelectedJob(null);
                      setCancelModalOpen(true);
                    }}
                    className="w-full py-2.5 px-4 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-900/40 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center justify-center space-x-1.5 cursor-pointer"
                  >
                    <span>✕</span>
                    <span>Cancel Clean Booking</span>
                  </button>
                  )}

                  {/* Bottom Back Button */}
                  <button
                    type="button"
                    onClick={() => setSelectedJob(null)}
                    className="w-full py-3 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-extrabold transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer shadow-xs"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back to Jobs</span>
                  </button>

                </div>
              ) : (
                // View Mode for completed/cancelled jobs
                <div className="space-y-4 border-t border-slate-100 dark:border-slate-850 pt-4 text-left">

                  {(selectedJob.status === 'cancelled' || selectedJob.status === 'rejected') && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 space-y-1">
                      <span className="text-[10px] font-black uppercase text-rose-600 dark:text-rose-400 flex items-center space-x-1">
                        <span>🚫 Job {selectedJob.status === 'rejected' ? 'Rejected' : 'Cancelled'}</span>
                      </span>
                      <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        Reason / Remarks: {selectedJob.cancelReason || 'No reason specified'}
                      </p>
                    </div>
                  )}

                  <div className="flex justify-between text-xs">
                    <span className="text-slate-450">Cleanup Notes:</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200 max-w-[250px] text-right">{selectedJob.workerNotes || 'No notes logged'}</span>
                  </div>

                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-450 font-bold">Payment Method:</span>
                    <div>
                      {getPaymentBadge(
                        selectedJob.paymentStatus || (selectedJob.paymentMode !== 'not_selected' ? 'received' : 'pending'),
                        selectedJob.paymentMode
                      )}
                    </div>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-450">Completed Time:</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">{new Date(selectedJob.completedAt).toLocaleString()}</span>
                  </div>

                  {/* Bottom Back Button */}
                  <button
                    type="button"
                    onClick={() => setSelectedJob(null)}
                    className="w-full py-3 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-extrabold transition-all active:scale-95 flex items-center justify-center space-x-2 cursor-pointer mt-4 shadow-xs"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back to Jobs</span>
                  </button>
                </div>
              )}

            </form>

          </div>
        </div>
      )}

      {/* Camera Capture Module */}
      {cameraActive && (
        <CameraCapture
          facingMode="environment"
          onCapture={handleCameraCapture}
          onClose={() => setCameraActive(false)}
        />
      )}

      {/* Cancellation / Rejection Remarks Modal */}
      {cancelModalOpen && cancelTargetJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-rose-200 dark:border-rose-900/40 p-6 max-w-md w-full shadow-2xl space-y-4 animate-scale-up">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center space-x-2 text-rose-600 dark:text-rose-400">
                <div className="h-8 w-8 rounded-xl bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center font-bold text-sm">
                  ✕
                </div>
                <div className="text-left">
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-white">
                    {cancelActionType === 'reject' ? 'Reject Clean Booking' : 'Cancel Clean Booking'}
                  </h3>
                  <p className="text-[10px] text-slate-400">Please provide a reason for cancelling this booking</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSubmittingCancel) {
                    setCancelModalOpen(false);
                    if (cancelTargetJob) {
                      setSelectedJob(cancelTargetJob);
                    }
                    setCancelTargetJob(null);
                    setCancelRemarks('');
                    setCancelError('');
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
                <span>Reason / Remarks *</span>
                <span className="text-[9px] font-bold text-rose-500 uppercase">Mandatory</span>
              </label>
              <textarea
                rows={4}
                value={cancelRemarks}
                onChange={(e) => {
                  setCancelRemarks(e.target.value);
                  if (cancelError) setCancelError('');
                }}
                placeholder="Enter reason why this booking is being cancelled (e.g. Customer cancelled, Address unreachable, Customer not answering phone, Emergency)..."
                className="w-full text-xs font-medium p-3 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/20 dark:bg-slate-950 text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                autoFocus
              />
              {cancelError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  ⚠️ {cancelError}
                </p>
              )}
              <p className="text-[10px] text-slate-400">
                This remark will be sent to admins and permanently saved in system records.
              </p>
            </div>

            {/* Actions */}
            <div className="flex justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={() => {
                  setCancelModalOpen(false);
                  if (cancelTargetJob) {
                    setSelectedJob(cancelTargetJob);
                  }
                  setCancelTargetJob(null);
                  setCancelRemarks('');
                  setCancelError('');
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingCancel || !cancelRemarks.trim()}
                onClick={handleConfirmWorkerCancel}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-xs shadow-md transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center space-x-1.5 cursor-pointer"
              >
                <span>{isSubmittingCancel ? 'Submitting...' : 'Confirm'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK MATERIAL REQUEST MODAL FOR WORKERS */}
      {materialModalOpen && (
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3 sm:p-4 pt-8 sm:pt-10 pb-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMaterialModalOpen(false);
          }}
        >
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-amber-500/30 flex flex-col max-h-[88vh] animate-scale-up">
            
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-amber-500/10 dark:bg-amber-500/5">
              <div className="flex items-center space-x-2.5">
                <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-md shadow-amber-500/20">
                  <Package className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-850 dark:text-white">
                    Request Cleaning Material
                  </h3>
                  <p className="text-[10px] text-slate-400">Chemicals, cloths, gloves ya tools ki requirement bhejein</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMaterialModalOpen(false)}
                className="text-slate-400 hover:text-slate-650 dark:hover:text-white rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleQuickMaterialSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs flex-1 text-left">
              
              {/* Urgency selection */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                  Priority / Urgency
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Normal', 'Urgent', 'Critical'] as const).map((level) => (
                    <button
                      type="button"
                      key={level}
                      onClick={() => setMaterialUrgency(level)}
                      className={`py-2 px-1 text-center rounded-xl text-xs font-extrabold border transition-all active:scale-95 cursor-pointer ${
                        materialUrgency === level
                          ? level === 'Critical'
                            ? 'bg-rose-500 text-white border-rose-600 shadow-sm'
                            : level === 'Urgent'
                            ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                            : 'bg-teal-500 text-white border-teal-600 shadow-sm'
                          : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {level === 'Critical' ? '🚨 Critical' : level === 'Urgent' ? '⚡ Urgent' : '🟢 Normal'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Needed By Date (Kab tak chahiye?) */}
              <div className="space-y-1.5 p-3 rounded-2xl bg-amber-500/5 border border-amber-500/20">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black text-amber-700 dark:text-amber-300 uppercase tracking-wider flex items-center space-x-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Kab Tak Chahiye? (Needed By Date) *</span>
                  </label>
                </div>
                
                {/* Quick Date Chips */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMaterialNeededByDate(getTodayString())}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all active:scale-95 cursor-pointer ${
                      materialNeededByDate === getTodayString()
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    ⚡ Aaj Chahiye (Today)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaterialNeededByDate(getTomorrowString())}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all active:scale-95 cursor-pointer ${
                      materialNeededByDate === getTomorrowString()
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    🌅 Kal Subah (Tomorrow)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaterialNeededByDate(getInTwoDaysString())}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all active:scale-95 cursor-pointer ${
                      materialNeededByDate === getInTwoDaysString()
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    📅 2 Din Me
                  </button>
                </div>

                <input
                  type="date"
                  required
                  min={getTodayString()}
                  value={materialNeededByDate}
                  onChange={(e) => setMaterialNeededByDate(e.target.value)}
                  className="w-full text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 outline-none focus:border-amber-500 dark:color-scheme-dark mt-1"
                />
              </div>

              {/* Items List (Multiple Materials Support) */}
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    Materials List ({quickMaterialItems.length} item{quickMaterialItems.length > 1 ? 's' : ''}) <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddQuickMaterialItem}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10.5px] font-extrabold border border-amber-500/30 transition-all active:scale-95 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>+ Add Another</span>
                  </button>
                </div>

                {quickMaterialItems.map((it, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 rounded-2xl space-y-2.5 relative shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md">
                        📦 Material #{idx + 1}
                      </span>
                      {quickMaterialItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQuickMaterialItem(idx)}
                          className="p-1 rounded-lg text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Material Select Dropdown */}
                    <div className="space-y-1">
                      <label className="block text-[9.5px] font-bold text-slate-450 uppercase">
                        Select Material from Dropdown:
                      </label>
                      <select
                        required
                        value={it.selectedCatalog}
                        onChange={(e) => handleQuickMaterialItemChange(idx, 'selectedCatalog', e.target.value)}
                        className="w-full text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 outline-none focus:border-amber-500 text-slate-800 dark:text-white"
                      >
                        <option value="">-- Choose Material / Chemical --</option>
                        {materialCatalog.map((c) => (
                          <option key={c._id} value={c.name}>
                            {c.name} {c.category ? `(${c.category})` : ''}
                          </option>
                        ))}
                        <option value="__CUSTOM__">✍️ Other / Custom Material (Not listed in dropdown)</option>
                      </select>
                    </div>

                    {/* Custom Material Name Input if selected */}
                    {it.selectedCatalog === '__CUSTOM__' && (
                      <div className="space-y-1 animate-fade-in">
                        <label className="block text-[9.5px] font-bold text-amber-600 dark:text-amber-400 uppercase flex items-center space-x-1">
                          <Edit3 className="h-3 w-3" />
                          <span>Custom Material Name:</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Special Stain Remover, Car Wax 500ml..."
                          value={it.customName}
                          onChange={(e) => handleQuickMaterialItemChange(idx, 'customName', e.target.value)}
                          className="w-full text-xs font-bold rounded-xl border border-amber-500/50 bg-white dark:bg-slate-950 p-2.5 outline-none focus:border-amber-500 text-slate-800 dark:text-white"
                        />
                      </div>
                    )}

                    {/* Quantity Row */}
                    <div className="space-y-1">
                      <label className="block text-[9.5px] font-bold text-slate-450 uppercase">
                        Quantity:
                      </label>
                      
                      {/* Quantity Preset Chips */}
                      <div className="flex flex-wrap gap-1 mb-1">
                        {['1 Unit', '2 Units', '5L Can', '1 Pack', '2 Packs'].map((q) => (
                          <button
                            type="button"
                            key={q}
                            onClick={() => handleQuickMaterialItemChange(idx, 'quantity', q)}
                            className={`px-2 py-0.5 rounded-md text-[9px] font-bold border transition-all active:scale-95 cursor-pointer ${
                              it.quantity === q
                                ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            {q}
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        required
                        placeholder="e.g. 2 Cans, 5 Litres, 10 Cloths, 1 Pair..."
                        value={it.quantity}
                        onChange={(e) => handleQuickMaterialItemChange(idx, 'quantity', e.target.value)}
                        className="w-full text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 outline-none focus:border-amber-500 text-slate-800 dark:text-white"
                      />
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddQuickMaterialItem}
                  className="w-full py-2 px-3 border border-dashed border-amber-500/40 hover:border-amber-500 rounded-xl text-amber-600 dark:text-amber-400 text-xs font-extrabold flex items-center justify-center space-x-1 transition-all active:scale-95 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>+ Add Another Material</span>
                </button>
              </div>

              {/* Optional Reason / Notes */}
              <div className="space-y-1 text-left">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                  Reason / Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Kal subah ke cleanup ke liye shampoo kam pad raha hai..."
                  value={materialReason}
                  onChange={(e) => setMaterialReason(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2.5 outline-none focus:border-amber-500 resize-none text-slate-800 dark:text-white"
                />
              </div>

              {/* Actions */}
              <div className="pt-2 space-y-2">
                <button
                  type="submit"
                  disabled={submittingMaterial}
                  className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-extrabold text-xs shadow-lg shadow-amber-500/25 transition-all active:scale-95 disabled:opacity-50 cursor-pointer flex items-center justify-center space-x-2"
                >
                  <Send className="h-4 w-4" />
                  <span>{submittingMaterial ? 'Submitting Request...' : 'Submit Material Request to Admin'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMaterialModalOpen(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

    </div>
  );

  // Helper helper to set edit notes without declaring state if we want to save space
  function setEditNotesState(val: string) {
    setTempNotes(val);
  }
};

export default WorkerJobs;

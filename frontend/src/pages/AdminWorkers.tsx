import React, { useEffect, useState } from 'react';
import api from '../utils/api';
import MapView from '../components/MapView';
import {
  Plus,
  Edit,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Eye,
  EyeOff,
  X,
  Phone,
  Mail,
  MapPin,
  Calendar,
  CreditCard,
  UserCheck,
  UserMinus,
  Star,
  CheckCircle,
  Briefcase,
  Coins,
  Clock
} from 'lucide-react';

interface AdminWorkersProps {
  companyFilter: 'All' | 'SofaShine' | 'CleanCruisers';
}

const AdminWorkers: React.FC<AdminWorkersProps> = ({ companyFilter }) => {
  const [workers, setWorkers] = useState<any[]>([]);
  // Current workers, or the ones who left the company.
  const [showLeft, setShowLeft] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedWorkerDetails, setSelectedWorkerDetails] = useState<any>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  
  // Modals visibility
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'jobs' | 'attendance' | 'finances'>('overview');

  // Form states
  const [editingWorkerId, setEditingWorkerId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [dailySalary, setDailySalary] = useState('');
  const [monthlySalary, setMonthlySalary] = useState('');
  const [company, setCompany] = useState<'SofaShine' | 'CleanCruisers' | 'Both'>('SofaShine');
  const [weeklyHoliday, setWeeklyHoliday] = useState<string>('None');
  // Detailing skill: the CleanCruisers app gives detailing bookings only to these workers.
  const [detailing, setDetailing] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [homeAddress, setHomeAddress] = useState('');
  const [homeLat, setHomeLat] = useState<string>('');
  const [homeLng, setHomeLng] = useState<string>('');
  const [detectingGPS, setDetectingGPS] = useState(false);

  const fetchWorkers = async () => {
    setLoading(true);
    try {
      const res = await api.get(`/workers?company=${companyFilter}&includeLeft=true`);
      setWorkers(res.data);
    } catch (err) {
      console.error('Failed to load workers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkers();
  }, [companyFilter]);

  const handleDetectHomeGPS = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }
    setDetectingGPS(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHomeLat(pos.coords.latitude.toFixed(6));
        setHomeLng(pos.coords.longitude.toFixed(6));
        setDetectingGPS(false);
      },
      (err) => {
        alert('Could not detect GPS location: ' + err.message);
        setDetectingGPS(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/workers', {
        name,
        email,
        password,
        phone,
        address,
        homeLocation: {
          address: homeAddress || address,
          lat: homeLat ? Number(homeLat) : undefined,
          lng: homeLng ? Number(homeLng) : undefined
        },
        aadhaarNumber,
        dailySalary: Number(dailySalary) || 0,
        monthlySalary: Number(monthlySalary) || 0,
        company,
        weeklyHoliday,
        skills: detailing ? ['detailing'] : [],
        photoDataUrl
      });
      alert('Worker added successfully!');
      setAddModalOpen(false);
      resetForm();
      fetchWorkers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to add worker');
    }
  };

  const handleEditWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWorkerId) return;

    try {
      await api.put(`/workers/${editingWorkerId}`, {
        name,
        email,
        phone,
        address,
        homeLocation: {
          address: homeAddress || address,
          lat: homeLat ? Number(homeLat) : undefined,
          lng: homeLng ? Number(homeLng) : undefined
        },
        aadhaarNumber,
        dailySalary: Number(dailySalary) || 0,
        monthlySalary: Number(monthlySalary) || 0,
        company,
        weeklyHoliday,
        skills: detailing ? ['detailing'] : [],
        photoDataUrl,
        newPassword: password || undefined
      });
      alert(password ? 'Worker details and password updated. The worker is logged out on other phones and must log in with the new password.' : 'Worker details updated successfully!');
      setEditModalOpen(false);
      resetForm();
      fetchWorkers();
      window.dispatchEvent(new CustomEvent('socket-update', {
        detail: { type: 'WORKER_UPDATED', workerId: editingWorkerId }
      }));
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to edit worker');
    }
  };

  const handleQuickToggleDetailing = async (worker: any) => {
    const has = (worker.skills || []).includes('detailing');
    const skills = has ? (worker.skills || []).filter((s: string) => s !== 'detailing') : [...(worker.skills || []), 'detailing'];
    try {
      await api.put(`/workers/${worker._id}`, { skills });
      setWorkers(prev => prev.map(w => w._id === worker._id ? { ...w, skills } : w));
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update the detailing skill');
    }
  };

  const handleQuickUpdateHoliday = async (workerId: string, newHoliday: string) => {
    try {
      await api.put(`/workers/${workerId}`, { weeklyHoliday: newHoliday });
      setWorkers(prev => prev.map(w => w._id === workerId ? { ...w, weeklyHoliday: newHoliday } : w));
      window.dispatchEvent(new CustomEvent('socket-update', {
        detail: { type: 'WORKER_UPDATED', workerId, weeklyHoliday: newHoliday }
      }));
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update weekly holiday');
      fetchWorkers();
    }
  };

  const handleWorkerLeft = async (worker: any) => {
    const id = worker._id;
    if (!window.confirm(`Mark ${worker.name} as left the company?\n\nThey can no longer log in or get bookings. Their name and old work stay in your records and exports.`)) return;
    try {
      await api.delete(`/workers/${id}`);
      alert(`${worker.name} is now under "Left company".`);
      fetchWorkers();
      window.dispatchEvent(new CustomEvent('socket-update', {
        detail: { type: 'WORKER_STATUS_CHANGED', workerId: id, status: 'deleted' }
      }));
    } catch (err: any) {
      alert(err.response?.data?.message || 'Could not mark the worker as left');
    }
  };

  const toggleWorkerStatus = async (worker: any) => {
    const nextStatus = worker.status === 'active' ? 'inactive' : 'active';
    try {
      await api.put(`/workers/${worker._id}`, { status: nextStatus });
      window.dispatchEvent(new CustomEvent('socket-update', {
        detail: { type: 'WORKER_STATUS_CHANGED', workerId: worker._id, status: nextStatus }
      }));
      fetchWorkers();
    } catch (err) {
      alert('Failed to update worker status');
    }
  };

  const handleOpenDetails = async (id: string) => {
    const basicWorker = workers.find(w => w._id === id);
    setSelectedWorkerDetails(basicWorker ? { worker: basicWorker } : null);
    setDetailsModalOpen(true);
    setLoadingDetails(true);
    setDetailTab('overview');
    try {
      const res = await api.get(`/workers/${id}`);
      setSelectedWorkerDetails(res.data);
    } catch (err) {
      alert('Failed to fetch worker details');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleDeletePayout = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this payment log? This will recalculate the remaining salary balance.')) return;
    try {
      await api.delete(`/salary/requests/${id}`);
      alert('Payment log deleted successfully!');
      if (selectedWorkerDetails?.worker?._id) {
        handleOpenDetails(selectedWorkerDetails.worker._id);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete payment log');
    }
  };

  const handleOpenEdit = (worker: any) => {
    setEditingWorkerId(worker._id);
    setPassword('');
    setShowRegisterPassword(false);
    setName(worker.name);
    setEmail(worker.email);
    setPhone(worker.phone);
    setAddress(worker.address || '');
    setHomeAddress(worker.homeLocation?.address || worker.address || '');
    setHomeLat(worker.homeLocation?.lat !== undefined ? String(worker.homeLocation.lat) : '');
    setHomeLng(worker.homeLocation?.lng !== undefined ? String(worker.homeLocation.lng) : '');
    setAadhaarNumber(worker.aadhaarNumber || '');
    setDailySalary(worker.dailySalary ? worker.dailySalary.toString() : '');
    setMonthlySalary(worker.monthlySalary ? worker.monthlySalary.toString() : '');
    setCompany(worker.company);
    setWeeklyHoliday(worker.weeklyHoliday || 'None');
    setDetailing((worker.skills || []).includes('detailing'));
    setPhotoDataUrl(worker.photo || '');
    setEditModalOpen(true);
  };

  const resetForm = () => {
    setEditingWorkerId(null);
    setName('');
    setEmail('');
    setPassword('');
    setPhone('');
    setAddress('');
    setHomeAddress('');
    setHomeLat('');
    setHomeLng('');
    setAadhaarNumber('');
    setDailySalary('');
    setMonthlySalary('');
    setCompany('SofaShine');
    setWeeklyHoliday('None');
    setDetailing(false);
    setPhotoDataUrl('');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoDataUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const leftWorkers = workers.filter((w) => w.leftAt);
  const shownWorkers = showLeft ? leftWorkers : workers.filter((w) => !w.leftAt);

  return (
    <div className="space-y-6">
      
      {/* Header controls */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-white">Worker Management</h2>
          <p className="text-xs text-slate-400 mt-0.5">Register, manage details, and track performance scores</p>
        </div>

        <button
          onClick={() => { resetForm(); setAddModalOpen(true); }}
          className="btn-blue-gradient flex items-center space-x-2 rounded-custom px-4 py-3.5 text-xs font-bold"
        >
          <Plus className="h-4.5 w-4.5" />
          <span>Register Worker</span>
        </button>
      </div>

      {(leftWorkers.length > 0 || showLeft) && (
        <div className="flex space-x-2">
          {[false, true].map((left) => (
            <button
              key={String(left)}
              type="button"
              onClick={() => setShowLeft(left)}
              aria-pressed={showLeft === left}
              className={`rounded-full px-4 py-2 text-xs font-bold border ${
                showLeft === left
                  ? 'bg-secondary/15 text-secondary border-secondary/30'
                  : 'bg-transparent text-slate-500 border-slate-200 dark:border-slate-700'
              }`}
            >
              {left ? `Left company (${leftWorkers.length})` : `Working now (${workers.length - leftWorkers.length})`}
            </button>
          ))}
        </div>
      )}

      {/* Workers table */}
      <div className="glass-card overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="animate-shimmer h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : shownWorkers.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-sm">
            {showLeft ? 'Nobody here has left.' : 'No workers registered for this criteria.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/50 text-[10px] font-bold text-slate-450 uppercase tracking-widest">
                  <th className="px-6 py-4">Worker</th>
                  <th className="px-6 py-4">Company</th>
                  <th className="px-6 py-4">Wage Rates</th>
                  <th className="px-6 py-4">Weekly Holiday</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Aadhaar</th>
                  <th className="px-6 py-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {shownWorkers.map((worker) => (
                  <tr key={worker._id} className="hover:bg-slate-50/40 dark:hover:bg-slate-900/40 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center space-x-3">
                        <img
                          src={worker.photo || `https://api.dicebear.com/7.x/initials/svg?seed=${worker.name}`}
                          alt={worker.name}
                          className="h-9 w-9 rounded-full object-cover border border-slate-200 dark:border-slate-800 shadow-sm"
                        />
                        <div>
                          <span className="block font-bold text-slate-850 dark:text-white text-xs">{worker.name}</span>
                          <span className="block text-[10px] text-slate-450 mt-0.5">{worker.phone}</span>
                        </div>
                      </div>
                    </td>

                    {/* Company */}
                    <td className="px-6 py-4">
                      <span className="inline-block text-[9px] font-bold bg-secondary/15 text-secondary px-2.5 py-0.5 rounded-full uppercase">
                        {worker.company}
                      </span>
                      {worker.company !== 'SofaShine' && (
                        <button
                          type="button"
                          onClick={() => handleQuickToggleDetailing(worker)}
                          aria-pressed={(worker.skills || []).includes('detailing')}
                          aria-label={`Detailing worker: ${worker.name}`}
                          title="The CleanCruisers app gives detailing bookings only to detailing workers"
                          className={`mt-1.5 block text-[9px] font-bold px-2.5 py-0.5 rounded-full uppercase border cursor-pointer ${
                            (worker.skills || []).includes('detailing')
                              ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                              : 'bg-transparent text-slate-400 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {(worker.skills || []).includes('detailing') ? '✓ Detailing' : '+ Detailing'}
                        </button>
                      )}
                    </td>

                    {/* Salary rates */}
                    <td className="px-6 py-4">
                      <div>
                        <span className="block font-medium text-slate-700 dark:text-slate-300">Daily: ₹{worker.dailySalary || Math.round((worker.monthlySalary || 0) / 30)}</span>
                        <span className="block text-[10px] text-slate-400 mt-0.5">Monthly: ₹{worker.monthlySalary}</span>
                      </div>
                    </td>

                    {/* Weekly Holiday Quick Selector */}
                    <td className="px-6 py-4">
                      <div className="flex items-center space-x-1.5">
                        <span className="text-amber-500 font-bold">🌴</span>
                        <select
                          value={worker.weeklyHoliday || 'None'}
                          onChange={(e) => handleQuickUpdateHoliday(worker._id, e.target.value)}
                          className="text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-amber-50/50 dark:bg-amber-950/20 text-slate-800 dark:text-slate-200 px-2 py-1 outline-none focus:border-amber-500 cursor-pointer"
                        >
                          <option value="None">None (No Off)</option>
                          <option value="Monday">Monday</option>
                          <option value="Tuesday">Tuesday</option>
                          <option value="Wednesday">Wednesday</option>
                          <option value="Thursday">Thursday</option>
                          <option value="Friday">Friday</option>
                          <option value="Saturday">Saturday</option>
                          <option value="Sunday">Sunday</option>
                        </select>
                      </div>
                    </td>

                    {/* Toggle Status */}
                    <td className="px-6 py-4">
                      <button
                        onClick={() => toggleWorkerStatus(worker)}
                        className={`flex items-center space-x-1 font-bold ${
                          worker.status === 'active' ? 'text-success' : 'text-slate-400'
                        }`}
                      >
                        {worker.status === 'active' ? <ToggleRight className="h-6 w-6" /> : <ToggleLeft className="h-6 w-6" />}
                        <span className="text-[10px] uppercase">{worker.leftAt ? 'Bring back' : worker.status}</span>
                      </button>
                      {worker.leftAt && (
                        <span className="block text-[10px] text-slate-400 mt-0.5">
                          Left {new Date(worker.leftAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      )}
                    </td>

                    {/* Aadhaar */}
                    <td className="px-6 py-4 text-slate-500 dark:text-slate-400">
                      {worker.aadhaarNumber || 'Not Saved'}
                    </td>

                    {/* Actions */}
                    <td className="px-6 py-4 text-center">
                      <div className="flex justify-center items-center space-x-3">
                        <button
                          onClick={() => handleOpenDetails(worker._id)}
                          className="rounded-full bg-slate-100 dark:bg-slate-800 p-2 text-slate-600 dark:text-slate-450 hover:bg-secondary/10 hover:text-secondary"
                          title="View Details"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(worker)}
                          className="rounded-full bg-slate-100 dark:bg-slate-800 p-2 text-slate-600 dark:text-slate-450 hover:bg-warning/10 hover:text-warning"
                          title="Edit Details"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        {!worker.leftAt && (
                        <button
                          onClick={() => handleWorkerLeft(worker)}
                          className="rounded-full bg-slate-100 dark:bg-slate-800 p-2 text-slate-600 dark:text-slate-450 hover:bg-danger/10 hover:text-danger"
                          title="Left the company"
                        >
                          <UserMinus className="h-4 w-4" />
                        </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Register Worker Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-955/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-slate-850 dark:text-white text-base">Register New Worker</h3>
              <button onClick={() => setAddModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            
            <form onSubmit={handleAddWorker} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Full Name <span className="text-red-500">*</span></label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary" />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-455 uppercase mb-1.5">Password <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <input
                      type={showRegisterPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Default: worker123"
                      className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 pr-10 outline-none focus:border-secondary"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegisterPassword(!showRegisterPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showRegisterPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Phone Number <span className="text-red-500">*</span></label>
                  <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Daily Salary (₹)</label>
                  <input
                    type="number"
                    value={dailySalary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDailySalary(val);
                      setMonthlySalary(val ? String(Number(Number(val) * 30).toFixed(2)) : '');
                    }}
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Monthly Salary (₹)</label>
                  <input
                    type="number"
                    value={monthlySalary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMonthlySalary(val);
                      setDailySalary(val ? String(Number(Number(val) / 30).toFixed(2)) : '');
                    }}
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-455 uppercase mb-1.5">Assigned Company <span className="text-red-500">*</span></label>
                  <select value={company} onChange={(e) => setCompany(e.target.value as any)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary">
                    <option value="SofaShine">SofaShine</option>
                    <option value="CleanCruisers">CleanCruisers</option>
                    <option value="Both">Both (Shared)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-amber-500 uppercase mb-1.5">🌴 Weekly Holiday (Off Day)</label>
                  <select value={weeklyHoliday} onChange={(e) => setWeeklyHoliday(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-amber-500 font-semibold text-slate-800 dark:text-slate-100">
                    <option value="None">None (No Off Day)</option>
                    <option value="Monday">Monday</option>
                    <option value="Tuesday">Tuesday</option>
                    <option value="Wednesday">Wednesday</option>
                    <option value="Thursday">Thursday</option>
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Sunday">Sunday</option>
                  </select>
                </div>
              </div>
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={detailing}
                  onChange={(e) => setDetailing(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <span>
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Does detailing (polish, wax, dry cleaning)</span>
                  <span className="block text-[10px] text-slate-400 mt-0.5">The CleanCruisers app gives detailing bookings only to workers ticked here.</span>
                </span>
              </label>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Aadhaar Card Number</label>
                <input
                  type="text"
                  value={aadhaarNumber}
                  onChange={(e) => setAadhaarNumber(e.target.value)}
                  placeholder="12-digit Aadhaar Number"
                  className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Address</label>
                <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary resize-none" />
              </div>

              {/* Home Location (for Google Maps daily KM calculation) */}
              <div className="p-3 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase">
                    🏠 Home Location (For Daily KM & Fuel Route)
                  </label>
                  <button
                    type="button"
                    onClick={handleDetectHomeGPS}
                    disabled={detectingGPS}
                    className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center space-x-1"
                  >
                    <span>{detectingGPS ? 'Detecting GPS...' : '📍 Use Current GPS'}</span>
                  </button>
                </div>
                <div>
                  <input
                    type="text"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    placeholder="Home Landmark / Street Address"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="any"
                    value={homeLat}
                    onChange={(e) => setHomeLat(e.target.value)}
                    placeholder="Home Latitude (e.g. 28.6139)"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                  <input
                    type="number"
                    step="any"
                    value={homeLng}
                    onChange={(e) => setHomeLng(e.target.value)}
                    placeholder="Home Longitude (e.g. 77.2090)"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Worker Profile Photo</label>
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="w-full text-xs outline-none" />
                {photoDataUrl && <img src={photoDataUrl} alt="Preview" className="h-16 w-16 rounded-full object-cover mt-2" />}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end space-x-3">
                <button type="button" onClick={() => setAddModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold">Cancel</button>
                <button type="submit" className="btn-blue-gradient rounded-lg px-5 py-2.5 text-xs font-bold">Register</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Worker Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-955/75 backdrop-blur-md p-4">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-slate-850 dark:text-white text-base">Edit Worker Details</h3>
              <button onClick={() => setEditModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            
            <form onSubmit={handleEditWorker} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-455 uppercase mb-1.5">Full Name</label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary" />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Phone Number</label>
                <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile number" className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 outline-none focus:border-secondary" />
                <span className="block text-[10px] text-slate-400 mt-1">The worker logs in with this number.</span>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">New Password</label>
                <div className="relative">
                  <input
                    type={showRegisterPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Leave blank to keep the current password"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 pr-10 outline-none focus:border-secondary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPassword(!showRegisterPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showRegisterPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <span className="block text-[10px] text-slate-400 mt-1">At least 6 characters. Saving a new password logs the worker out on other phones.</span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Assigned Company</label>
                  <select value={company} onChange={(e) => setCompany(e.target.value as any)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 outline-none focus:border-secondary">
                    <option value="SofaShine">SofaShine</option>
                    <option value="CleanCruisers">CleanCruisers</option>
                    <option value="Both">Both (Shared)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-amber-500 uppercase mb-1.5">🌴 Weekly Holiday (Off Day)</label>
                  <select value={weeklyHoliday} onChange={(e) => setWeeklyHoliday(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3 outline-none focus:border-amber-500 font-semibold text-slate-800 dark:text-slate-100">
                    <option value="None">None (No Off Day)</option>
                    <option value="Monday">Monday</option>
                    <option value="Tuesday">Tuesday</option>
                    <option value="Wednesday">Wednesday</option>
                    <option value="Thursday">Thursday</option>
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Sunday">Sunday</option>
                  </select>
                </div>
              </div>
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={detailing}
                  onChange={(e) => setDetailing(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <span>
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Does detailing (polish, wax, dry cleaning)</span>
                  <span className="block text-[10px] text-slate-400 mt-0.5">The CleanCruisers app gives detailing bookings only to workers ticked here.</span>
                </span>
              </label>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Daily Salary (₹)</label>
                  <input
                    type="number"
                    required
                    value={dailySalary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDailySalary(val);
                      setMonthlySalary(val ? String(Number(Number(val) * 30).toFixed(2)) : '');
                    }}
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Monthly Salary (₹)</label>
                  <input
                    type="number"
                    required
                    value={monthlySalary}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMonthlySalary(val);
                      setDailySalary(val ? String(Number(Number(val) / 30).toFixed(2)) : '');
                    }}
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Aadhaar Card Number</label>
                <input type="text" value={aadhaarNumber} onChange={(e) => setAadhaarNumber(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-3 outline-none focus:border-secondary" />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-455 uppercase mb-1.5">Address</label>
                <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-955/50 p-3 outline-none focus:border-secondary resize-none" />
              </div>

              {/* Home Location (for Google Maps daily KM calculation) */}
              <div className="p-3 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase">
                    🏠 Home Location (For Daily KM & Fuel Route)
                  </label>
                  <button
                    type="button"
                    onClick={handleDetectHomeGPS}
                    disabled={detectingGPS}
                    className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center space-x-1"
                  >
                    <span>{detectingGPS ? 'Detecting GPS...' : '📍 Use Current GPS'}</span>
                  </button>
                </div>
                <div>
                  <input
                    type="text"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    placeholder="Home Landmark / Street Address"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="any"
                    value={homeLat}
                    onChange={(e) => setHomeLat(e.target.value)}
                    placeholder="Home Latitude (e.g. 28.6139)"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                  <input
                    type="number"
                    step="any"
                    value={homeLng}
                    onChange={(e) => setHomeLng(e.target.value)}
                    placeholder="Home Longitude (e.g. 77.2090)"
                    className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-450 uppercase mb-1.5">Update Photo</label>
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="w-full text-xs outline-none" />
                {photoDataUrl && <img src={photoDataUrl} alt="Preview" className="h-16 w-16 rounded-full object-cover mt-2 border border-slate-200" />}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end space-x-3">
                <button type="button" onClick={() => setEditModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold">Cancel</button>
                <button type="submit" className="btn-blue-gradient rounded-lg px-5 py-2.5 text-xs font-bold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Worker Profile Detail View Modal */}
      {detailsModalOpen && selectedWorkerDetails && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-955/70 backdrop-blur-md p-4">
          <div className="relative w-full max-w-5xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
              <div>
                <span className="text-[10px] font-bold text-secondary uppercase tracking-widest block">Worker Administration</span>
                <h3 className="font-bold text-slate-850 dark:text-white text-base mt-0.5">Worker Profile & History</h3>
              </div>
              <button
                onClick={() => setDetailsModalOpen(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-350 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center space-x-1.5 text-xs font-bold"
              >
                <span>Close Details</span>
                <span className="text-[10px]">✕</span>
              </button>
            </div>

            {/* Profile contents */}
            <div className="p-6 md:p-8 grid grid-cols-1 md:grid-cols-3 gap-6 overflow-y-auto flex-1 text-xs">
              
              {/* Left Column: Bio info card */}
              <div className="space-y-4">
                <div className="glass-card p-5 text-center flex flex-col items-center">
                  <img
                    src={selectedWorkerDetails.worker.photo || `https://api.dicebear.com/7.x/initials/svg?seed=${selectedWorkerDetails.worker.name}`}
                    alt={selectedWorkerDetails.worker.name}
                    className="h-24 w-24 rounded-full object-cover border-2 border-secondary mb-3 shadow-lg"
                  />
                  <h4 className="font-bold text-sm text-slate-800 dark:text-slate-100">{selectedWorkerDetails.worker.name}</h4>
                  <span className="inline-block text-[9px] font-bold bg-secondary/15 text-secondary px-2.5 py-0.5 rounded-full uppercase mt-1">
                    {selectedWorkerDetails.worker.company}
                  </span>
                  
                  <div className="flex items-center space-x-1.5 text-xs text-amber-500 mt-3 font-semibold">
                    <Star className="h-4 w-4 fill-current" />
                    <span>Score: {selectedWorkerDetails.stats ? `${selectedWorkerDetails.stats.performanceScore} / 100` : '...'}</span>
                  </div>
                </div>

                {/* Details list card */}
                <div className="glass-card p-5 space-y-2.5 text-xs">
                  <div className="flex items-center space-x-2">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <span>{selectedWorkerDetails.worker.email}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Phone className="h-4 w-4 text-slate-400" />
                    <span>{selectedWorkerDetails.worker.phone}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Calendar className="h-4 w-4 text-slate-400" />
                    <span>Joined: {new Date(selectedWorkerDetails.worker.joiningDate).toLocaleDateString()}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <CreditCard className="h-4 w-4 text-slate-400" />
                    <span>Aadhaar: {selectedWorkerDetails.worker.aadhaarNumber || 'Not Saved'}</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-amber-500 font-bold">🌴</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      Weekly Holiday: {selectedWorkerDetails.worker.weeklyHoliday && selectedWorkerDetails.worker.weeklyHoliday !== 'None' ? selectedWorkerDetails.worker.weeklyHoliday : 'No Off Day (Full Week)'}
                    </span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <MapPin className="h-4 w-4 text-slate-400" />
                    <span>Address: {selectedWorkerDetails.worker.address || 'N/A'}</span>
                  </div>
                </div>
              </div>

              {/* Right Column (Colspan 2) */}
              <div className="md:col-span-2 space-y-6 flex flex-col">
                
                {/* Tabs bar */}
                <div className="flex space-x-1 border-b border-slate-200 dark:border-slate-800 pb-px">
                  {(['overview', 'jobs', 'attendance', 'finances'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setDetailTab(tab)}
                      className={`px-4 py-2 text-xs font-bold uppercase tracking-wider transition-colors border-b-2 -mb-px ${
                        detailTab === tab
                          ? 'border-secondary text-secondary'
                          : 'border-transparent text-slate-400 hover:text-slate-650 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {/* Tab content conditional rendering */}
                <div className="flex-1 overflow-y-auto pt-2 space-y-4">
                  {loadingDetails ? (
                    <div className="flex flex-col items-center justify-center py-20 space-y-3">
                      <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-secondary" />
                      <span className="text-slate-400 font-medium">Fetching history dossier...</span>
                    </div>
                  ) : (
                    <>
                      {detailTab === 'overview' && (
                    <div className="space-y-6">
                      {/* Statistics counts grid */}
                      <div className="grid grid-cols-3 gap-4">
                        <div className="glass-card p-4 text-center">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-widest">Total Jobs</span>
                          <span className="block text-xl font-extrabold text-slate-800 dark:text-white mt-1">{selectedWorkerDetails.stats.totalJobs}</span>
                        </div>
                        <div className="glass-card p-4 text-center">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-widest">Job Completion</span>
                          <span className="block text-xl font-extrabold text-success mt-1">{selectedWorkerDetails.stats.completionRate}%</span>
                        </div>
                        <div className="glass-card p-4 text-center">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-widest">Attendance Rate</span>
                          <span className="block text-xl font-extrabold text-secondary mt-1">{selectedWorkerDetails.stats.attendanceRate}%</span>
                        </div>
                      </div>

                      {/* GPS Live Position view */}
                      {selectedWorkerDetails.worker.currentLocation?.lat && (
                        <div className="glass-card p-4 space-y-2">
                          <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Latest GPS Tracked Coordinates</span>
                          <div className="h-48">
                            <MapView
                              pins={[{
                                id: selectedWorkerDetails.worker._id,
                                name: selectedWorkerDetails.worker.name,
                                lat: selectedWorkerDetails.worker.currentLocation.lat,
                                lng: selectedWorkerDetails.worker.currentLocation.lng,
                                type: 'worker'
                              }]}
                              center={{
                                lat: selectedWorkerDetails.worker.currentLocation.lat,
                                lng: selectedWorkerDetails.worker.currentLocation.lng
                              }}
                              zoom={14}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'jobs' && (
                    <div className="space-y-3">
                      <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Job Commits History</span>
                      <div className="max-h-[45vh] overflow-y-auto space-y-3">
                        {(!selectedWorkerDetails.jobs || selectedWorkerDetails.jobs.length === 0) ? (
                          <p className="text-center text-xs text-slate-400 py-6">No cleanup jobs assigned to this worker.</p>
                        ) : (
                          selectedWorkerDetails.jobs.map((job: any) => (
                            <div key={job._id} className="p-4 rounded-2xl bg-slate-50/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                              <div className="flex justify-between items-start">
                                <div>
                                  <h5 className="font-bold text-slate-805 dark:text-slate-100">{job.title}</h5>
                                  <p className="text-[10px] text-slate-400 mt-0.5">Client: {job.clientName} ({job.clientPhone})</p>
                                </div>
                                <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                                  job.status === 'completed' ? 'bg-success/15 text-success' :
                                  job.status === 'started' ? 'bg-secondary/15 text-secondary' :
                                  'bg-warning/15 text-warning'
                                }`}>
                                  {job.status}
                                </span>
                              </div>
                              
                              <div className="text-[11px] text-slate-500 space-y-1">
                                <div>📍 Address: <span className="font-medium text-slate-705 dark:text-slate-300">{job.address}</span></div>
                                <div className="grid grid-cols-2 gap-2 pt-1.5 mt-1.5 border-t border-slate-100 dark:border-slate-800/60 text-[10px] text-slate-400">
                                  <div>💵 Charged Price: <span className="font-bold text-slate-700 dark:text-slate-200">₹{job.price || 0}</span></div>
                                  <div>⏰ Scheduled: <span className="font-semibold text-secondary">{job.date || 'N/A'} ({job.timeSlot || 'N/A'})</span></div>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'attendance' && (
                    <div className="space-y-3">
                      <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Attendance Register</span>
                      <div className="max-h-[45vh] overflow-y-auto space-y-2.5">
                        {(!selectedWorkerDetails.attendance || selectedWorkerDetails.attendance.length === 0) ? (
                          <p className="text-center text-xs text-slate-400 py-6">No attendance records found.</p>
                        ) : (
                          selectedWorkerDetails.attendance.map((att: any) => (
                            <div key={att._id} className="flex justify-between items-center text-xs p-3 rounded-2xl bg-slate-50/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                              <div>
                                <span className="font-bold text-slate-800 dark:text-slate-150">{att.date}</span>
                                <span className="text-[10px] text-slate-400 block mt-0.5">
                                  Clocked: {new Date(att.checkInTime).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              <div className="flex items-center space-x-3">
                                {att.selfie && att.selfie.startsWith('http') && (
                                  <a href={att.selfie} target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-secondary hover:underline">Selfie</a>
                                )}
                                <span className={`rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase ${
                                  att.status === 'present' ? 'bg-success/15 text-success' :
                                  att.status === 'late' ? 'bg-warning/15 text-warning' :
                                  'bg-slate-200 text-slate-500'
                                }`}>
                                  {att.status}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'finances' && (
                    <div className="space-y-4">
                      {/* Financial Salary Dossier Cards */}
                      <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Salary Ledger & Advance Payouts</span>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="glass-card p-4">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Regular Daily Rate</span>
                          <span className="block text-xl font-extrabold text-slate-850 dark:text-white mt-1">
                            ₹{selectedWorkerDetails.worker.dailySalary || Math.round((selectedWorkerDetails.worker.monthlySalary || 0) / 30)}
                          </span>
                        </div>
                        <div className="glass-card p-4">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Calculated Monthly Rate</span>
                          <span className="block text-xl font-extrabold text-slate-855 dark:text-white mt-1">₹{selectedWorkerDetails.worker.monthlySalary || 0}</span>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Advances & Payout Logs</span>
                        <div className="max-h-[30vh] overflow-y-auto space-y-2">
                          {(!selectedWorkerDetails.payouts || selectedWorkerDetails.payouts.length === 0) ? (
                            <p className="text-center text-xs text-slate-400 py-4">No logged advances or payouts.</p>
                          ) : (
                            selectedWorkerDetails.payouts.map((pay: any) => (
                              <div key={pay._id} className="p-3 rounded-2xl bg-slate-50/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-xs flex justify-between items-center">
                                <div>
                                  <div className="flex items-center space-x-2">
                                    <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded ${
                                      pay.type === 'advance' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success'
                                    }`}>
                                      {pay.type.replace('_', ' ')}
                                    </span>
                                    <span className="text-[10px] text-slate-400">{pay.paymentMode || 'Online'}</span>
                                  </div>
                                  <span className="block text-[10px] text-slate-450 mt-1">
                                    Date: {pay.paymentTime ? new Date(pay.paymentTime).toLocaleString() : new Date(pay.createdAt).toLocaleString()}
                                  </span>
                                  {pay.reason && (
                                    <span className="block text-[10px] text-slate-400 font-medium mt-0.5">Reason: {pay.reason}</span>
                                  )}
                                </div>
                                <div className="flex items-center space-x-3.5">
                                  <span className="text-sm font-extrabold text-slate-850 dark:text-white">₹{pay.amount}</span>
                                  <button
                                    onClick={() => handleDeletePayout(pay._id)}
                                    className="text-danger hover:text-red-750 p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                    title="Delete payment log"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                    </>
                  )}
                </div>

              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default AdminWorkers;

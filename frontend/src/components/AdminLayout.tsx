import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import api from '../utils/api';
import PendingMaterialAlertModal, { type PendingMaterialRequest } from './PendingMaterialAlertModal';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  DollarSign,
  FileSpreadsheet,
  Settings as SettingsIcon,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  Sparkles,
  Map,
  CheckCircle2,
  Clock,
  MapPin,
  History,
  Activity,
  ClipboardList,
  Compass,
  Wallet,
  CreditCard,
  MessageSquare,
  Database,
  ShieldCheck,
  Package,
  Inbox,
  Tags,
  CalendarDays,
  UserRound
} from 'lucide-react';

interface AdminLayoutProps {
  children: React.ReactNode;
  selectedCompany: 'All' | 'SofaShine' | 'CleanCruisers';
  setSelectedCompany: (company: 'All' | 'SofaShine' | 'CleanCruisers') => void;
}

const AdminLayout: React.FC<AdminLayoutProps> = ({
  children,
  selectedCompany,
  setSelectedCompany
}) => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isItemActive = (path: string) => {
    return location.pathname === path;
  };

  // Pending Material Requests State & Auto-Alert
  const [pendingMaterialRequests, setPendingMaterialRequests] = useState<PendingMaterialRequest[]>([]);
  const [materialAlertOpen, setMaterialAlertOpen] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState<number>(() => {
    const saved = sessionStorage.getItem('shinestaff_material_alert_snoozed_until');
    return saved ? parseInt(saved, 10) : 0;
  });

  const fetchPendingMaterials = async () => {
    try {
      const res = await api.get('/material-requests?status=pending');
      const list: PendingMaterialRequest[] = res.data || [];
      setPendingMaterialRequests(list);

      // If pending requests exist and snooze time has passed, auto-open dialog!
      const currentSnooze = sessionStorage.getItem('shinestaff_material_alert_snoozed_until');
      const snoozeTime = currentSnooze ? parseInt(currentSnooze, 10) : 0;
      if (list.length > 0 && Date.now() > snoozeTime) {
        setMaterialAlertOpen(true);
      }
    } catch (err) {
      console.error('Failed to fetch pending material requests in AdminLayout:', err);
    }
  };

  useEffect(() => {
    // 1. Check immediately whenever ShineStaff admin layout mounts
    fetchPendingMaterials();

    // 2. Poll every 3 minutes as background backup
    const interval = setInterval(fetchPendingMaterials, 180000);

    // 3. Real-time instant reactive wakeup on Socket event
    const handleSocketUpdate = (e: any) => {
      const detail = e.detail;
      if (detail && (detail.type === 'MATERIAL_REQUEST_SUBMITTED' || detail.type === 'MATERIAL_REQUEST_UPDATED')) {
        // Reset snooze because a fresh request arrived or status changed
        sessionStorage.removeItem('shinestaff_material_alert_snoozed_until');
        setSnoozedUntil(0);
        fetchPendingMaterials().then(() => {
          setMaterialAlertOpen(true);
        });
      }
    };

    window.addEventListener('socket-update', handleSocketUpdate);
    return () => {
      clearInterval(interval);
      window.removeEventListener('socket-update', handleSocketUpdate);
    };
  }, []);

  // CleanCruisers app Inbox count (badge)
  const [appInboxCount, setAppInboxCount] = useState(0);
  useEffect(() => {
    const loadCount = () =>
      api
        .get('/app-admin/inbox/count')
        .then((r) => setAppInboxCount(r.data.count ?? 0))
        .catch(() => {});
    loadCount();
    const t = setInterval(loadCount, 60000);
    const onSocket = (e: any) => {
      if (String(e.detail?.type ?? '').startsWith('APP_')) loadCount();
    };
    window.addEventListener('socket-update', onSocket);
    window.addEventListener('app-inbox-changed', loadCount);
    return () => {
      clearInterval(t);
      window.removeEventListener('socket-update', onSocket);
      window.removeEventListener('app-inbox-changed', loadCount);
    };
  }, []);

  const handleSnooze = (minutes = 30) => {
    const until = Date.now() + minutes * 60 * 1000;
    sessionStorage.setItem('shinestaff_material_alert_snoozed_until', String(until));
    setSnoozedUntil(until);
    setMaterialAlertOpen(false);
  };

  const menuItems = [
    { name: 'App Inbox', path: '/admin/app-inbox', icon: Inbox, color: 'text-emerald-500' },
    { name: 'App Day Board', path: '/admin/app-day', icon: CalendarDays, color: 'text-emerald-500' },
    { name: 'App customers', path: '/admin/app-customers', icon: UserRound, color: 'text-emerald-500' },
    { name: 'Job Scheduling', path: '/admin/jobs', icon: Briefcase, color: 'text-orange-500' },
    { name: 'Operations HUD', path: '/admin/operations-hud', icon: Activity, color: 'text-rose-500' },
    { name: "Attendance", path: '/admin/attendance-logs', icon: CheckCircle2, color: 'text-emerald-500' },
    { name: 'Live GPS Tracking', path: '/admin/map-tracking', icon: Map, color: 'text-violet-500' },
    { name: 'Worker Management', path: '/admin/workers', icon: Users, color: 'text-indigo-500' },
    { name: '📦 Material Requests', path: '/admin/materials', icon: Package, color: 'text-amber-500' },
    { name: '📱 WhatsApp & Engagement', path: '/admin/whatsapp-engagement', icon: MessageSquare, color: 'text-emerald-600' },
    { name: 'Payment Collection', path: '/admin/payments', icon: Wallet, color: 'text-emerald-500' },
    { name: 'Payroll & Salary', path: '/admin/salary', icon: DollarSign, color: 'text-teal-500' },
    { name: 'Overtime Charges', path: '/admin/overtime', icon: Clock, color: 'text-amber-500' },
    { name: 'Worker Travel & Expenses', path: '/admin/travel-expenses', icon: Compass, color: 'text-orange-600' },
    { name: 'Export Reports', path: '/admin/reports', icon: FileSpreadsheet, color: 'text-cyan-500' },
    { name: 'Database Backup', path: '/admin/database-backup', icon: Database, color: 'text-indigo-600' },
    { name: 'Log Daily Clean Job', path: '/admin/log-daily-jobs', icon: ClipboardList, color: 'text-sky-500' },
    { name: 'Audit Log', path: '/admin/audit-log', icon: History, color: 'text-fuchsia-500' },
    { name: 'App Catalog & Rules', path: '/admin/app-catalog', icon: Tags, color: 'text-emerald-600' },
    { name: 'Company Settings', path: '/admin/settings', icon: SettingsIcon, color: 'text-slate-500' }
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex transition-colors duration-300 relative overflow-x-hidden max-w-full">
      
      {/* Background glowing blobs */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none select-none z-0">
        <div className="absolute top-20 left-10 h-[300px] w-[300px] rounded-full bg-blue-500/10 dark:bg-blue-600/5 blur-[80px]" />
        <div className="absolute bottom-20 right-10 h-[250px] w-[250px] rounded-full bg-violet-400/10 dark:bg-violet-600/5 blur-[80px]" />
      </div>

      {/* 1. Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 glass-panel border-r border-slate-205/60 dark:border-slate-800/65 p-6 space-y-6 shrink-0 z-10 fixed inset-y-0 left-0">
        
        {/* Sidebar Header branding */}
        <div className="flex items-center space-x-2.5 px-2">
          <div className="rounded-xl bg-gradient-to-tr from-secondary to-blue-500 p-2.5 text-white shadow-md shadow-blue-500/10">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 dark:text-white text-sm tracking-tight">ShineStaff</h1>
            <span className="text-[9px] text-slate-400 font-bold tracking-widest uppercase block">Admin Hub</span>
          </div>
        </div>

        {/* Menu Navigation list */}
        <nav className="space-y-1.5 pt-4 overflow-y-auto flex-1 pr-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.path);
            return (
              <Link
                key={item.name}
                to={item.path}
                className={`flex items-center space-x-3 rounded-custom px-4 py-3 text-xs font-bold transition-all relative overflow-hidden group ${
                  active
                    ? 'bg-gradient-to-r from-secondary to-blue-600 text-white shadow-md shadow-blue-500/10 font-extrabold scale-[1.02]'
                    : 'text-slate-550 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100/60 dark:hover:bg-slate-800/30'
                }`}
              >
                {/* Active left indicator bar */}
                {active && (
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-white rounded-r-md" />
                )}
                <Icon className={`h-4 w-4 transition-transform ${active ? 'text-white' : `${item.color} group-hover:scale-110`}`} />
                <span className="flex-1 text-left">{item.name}</span>
                {item.path === '/admin/app-inbox' && appInboxCount > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500 text-white shadow-xs">
                    {appInboxCount}
                  </span>
                )}
                {item.path === '/admin/materials' && pendingMaterialRequests.length > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white shadow-xs animate-pulse">
                    {pendingMaterialRequests.length}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Sign Out Button nested right after Company Settings */}
          <button
            onClick={handleLogout}
            className="flex w-full items-center space-x-3 rounded-custom bg-danger/10 text-danger hover:bg-danger/15 px-4 py-3 text-xs font-bold transition-colors mt-2"
          >
            <LogOut className="h-4 w-4 text-danger animate-pulse" />
            <span>Sign Out</span>
          </button>
        </nav>
      </aside>

      {/* 2. Mobile sidebar drawer (slide-shift style) */}
      <aside className={`lg:hidden fixed inset-y-0 left-0 z-[9999] w-64 bg-white dark:bg-slate-900 border-r border-slate-205 dark:border-slate-800 p-6 flex flex-col overflow-y-auto space-y-6 transition-transform duration-300 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <button
          onClick={() => setSidebarOpen(false)}
          className="absolute top-4 right-4 rounded-full p-1.5 text-slate-405 hover:bg-slate-105 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center space-x-2.5 mb-2">
          <div className="rounded-xl bg-gradient-to-tr from-secondary to-blue-500 p-2 text-white shadow-md">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="font-bold text-slate-900 dark:text-white text-xs tracking-tight">ShineStaff</h1>
            <span className="text-[8px] text-slate-400 font-bold tracking-widest uppercase block">Admin Hub</span>
          </div>
        </div>

        <nav className="space-y-1.5 pt-4 overflow-y-auto flex-1 pr-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item.path);
            return (
              <Link
                key={item.name}
                to={item.path}
                className={`flex items-center space-x-3 rounded-custom px-4 py-3 text-xs font-bold transition-all relative overflow-hidden group ${
                  active
                    ? 'bg-gradient-to-r from-secondary to-blue-600 text-white shadow-md font-extrabold scale-[1.02]'
                    : 'text-slate-550 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100/60 dark:hover:bg-slate-800/30'
                }`}
                onClick={() => setSidebarOpen(false)}
              >
                {active && (
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-white rounded-r-md" />
                )}
                <Icon className={`h-4.5 w-4.5 transition-transform ${active ? 'text-white' : `${item.color} group-hover:scale-110`}`} />
                <span className="flex-1 text-left">{item.name}</span>
                {item.path === '/admin/app-inbox' && appInboxCount > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500 text-white shadow-xs">
                    {appInboxCount}
                  </span>
                )}
                {item.path === '/admin/materials' && pendingMaterialRequests.length > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white shadow-xs animate-pulse">
                    {pendingMaterialRequests.length}
                  </span>
                )}
              </Link>
            );
          })}

          <button
            onClick={() => {
              setSidebarOpen(false);
              navigate('/admin/profile');
            }}
            className="flex w-full items-center space-x-3 rounded-custom bg-amber-500/10 text-amber-600 dark:text-amber-400 px-4 py-3 text-xs font-bold mt-2"
          >
            <ShieldCheck className="h-4 w-4 text-amber-500" />
            <span>🔒 Admin Profile & Security Hub</span>
          </button>

          <button
            onClick={() => {
              setSidebarOpen(false);
              handleLogout();
            }}
            className="flex w-full items-center space-x-3 rounded-custom bg-danger/10 text-danger px-4 py-3 text-xs font-bold mt-2"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </nav>
      </aside>

      {sidebarOpen && (
        <div 
          className="lg:hidden fixed inset-0 z-[9998] bg-slate-950/40" 
          style={{ backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
          onClick={() => setSidebarOpen(false)} 
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 z-30 relative max-w-full lg:ml-64">
        
        {/* Top Navbar */}
        <header className={`fixed top-0 right-0 z-40 flex items-center justify-between border-b border-slate-205 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 box-border overflow-x-hidden transition-all duration-300 lg:left-64 ${sidebarOpen ? 'left-64' : 'left-0'}`}>
          <div className="flex items-center space-x-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="lg:hidden rounded-full p-1.5 text-slate-550 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="h-6 w-6" />
            </button>
            
            {/* Multi-company filters */}
            <div className="flex items-center space-x-2 bg-slate-100 dark:bg-slate-900 rounded-xl p-1.5 border border-slate-200/40 dark:border-slate-800/40">
              {['All', 'SofaShine', 'CleanCruisers'].map((comp) => (
                <button
                  key={comp}
                  onClick={() => setSelectedCompany(comp as any)}
                  className={`rounded-lg px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-all ${
                    selectedCompany === comp
                      ? 'bg-gradient-to-r from-secondary to-blue-500 text-white shadow-sm font-extrabold'
                      : 'text-slate-400 hover:text-slate-650 dark:hover:text-slate-300'
                  }`}
                >
                  {comp}
                </button>
              ))}
            </div>
          </div>

          {/* Quick HUD controls */}
          <div className="flex items-center space-x-2 sm:space-x-3 md:space-x-4">
            {pendingMaterialRequests.length > 0 && (
              <button
                type="button"
                onClick={() => setMaterialAlertOpen(true)}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/15 via-orange-500/15 to-rose-500/15 hover:from-amber-500/25 hover:to-rose-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-black transition-all cursor-pointer shadow-xs animate-pulse"
                title="Pending Material Requests from workers. Click to view & dispatch!"
              >
                <Package className="h-4 w-4 text-orange-500 animate-bounce" />
                <span className="hidden sm:inline">Material Request:</span>
                <span className="bg-rose-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-black shadow-2xs">
                  {pendingMaterialRequests.length}
                </span>
                <span className="hidden md:inline">Action Needed</span>
              </button>
            )}

            <button
              onClick={toggleTheme}
              className="rounded-full p-2 text-slate-555 hover:bg-slate-105 dark:hover:bg-slate-900 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Logout button visible on mobile/tablet */}
            <button
              onClick={handleLogout}
              className="lg:hidden rounded-full p-2 text-danger hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>

            <div
              onClick={() => navigate('/admin/profile')}
              className="flex items-center space-x-2.5 cursor-pointer hover:opacity-90 transition-all px-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent hover:border-slate-200 dark:hover:border-slate-800"
              title="Admin Profile (Dashboard & Security Hub 🔒)"
            >
              <img
                src={user?.photo || `https://api.dicebear.com/7.x/initials/svg?seed=${user?.name || 'Admin'}`}
                alt={user?.name}
                className="h-8 w-8 rounded-full object-cover border-2 border-amber-500/50 shadow-xs"
              />
              <div className="hidden md:flex flex-col text-left">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-tight">
                  {user?.name || 'Admin'}
                </span>
                <span className="text-[9px] font-extrabold text-amber-500 flex items-center space-x-0.5">
                  <span>🔒 Security Hub</span>
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 md:p-8 pt-24 md:pt-28 overflow-y-auto bg-slate-50/50 dark:bg-slate-955/50 transition-all duration-300">
          {children}
        </main>
      </div>

      {/* Auto-Alert Dialog for Pending Material Requests */}
      <PendingMaterialAlertModal
        isOpen={materialAlertOpen}
        onClose={() => setMaterialAlertOpen(false)}
        requests={pendingMaterialRequests}
        onStatusUpdated={fetchPendingMaterials}
        onSnooze={handleSnooze}
      />

    </div>
  );
};

export default AdminLayout;

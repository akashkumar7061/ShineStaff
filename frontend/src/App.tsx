import React, { useState, useEffect, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { io as socketIO } from 'socket.io-client';
import { Sparkles, AlertTriangle, Volume2, Briefcase, RefreshCw } from 'lucide-react';
import api from './utils/api';

// Code-split Lazy Loaded Pages for Instant Reload & High Performance
const Login = lazy(() => import('./pages/Login'));
const WorkerHome = lazy(() => import('./pages/WorkerHome'));
const WorkerJobs = lazy(() => import('./pages/WorkerJobs'));
const WorkerAttendance = lazy(() => import('./pages/WorkerAttendance'));
const WorkerLeaves = lazy(() => import('./pages/WorkerLeaves'));
const WorkerSalary = lazy(() => import('./pages/WorkerSalary'));
const WorkerProfile = lazy(() => import('./pages/WorkerProfile'));
const WorkerQR = lazy(() => import('./pages/WorkerQR'));
const WorkerMaterials = lazy(() => import('./pages/WorkerMaterials'));

import WorkerLayout from './components/WorkerLayout';
import AdminLayout from './components/AdminLayout';

const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const AdminWorkers = lazy(() => import('./pages/AdminWorkers'));
const AdminJobs = lazy(() => import('./pages/AdminJobs'));
const AdminWhatsAppEngagement = lazy(() => import('./pages/AdminWhatsAppEngagement'));
const AdminMaterials = lazy(() => import('./pages/AdminMaterials'));
const AdminSalary = lazy(() => import('./pages/AdminSalary'));
const AdminReports = lazy(() => import('./pages/AdminReports'));
const AdminDatabaseBackup = lazy(() => import('./pages/AdminDatabaseBackup'));
const AdminSettings = lazy(() => import('./pages/AdminSettings'));
const AdminAuditLog = lazy(() => import('./pages/AdminAuditLog'));
const AdminBIDashboard = lazy(() => import('./pages/AdminBIDashboard'));
const AdminLogDailyJobs = lazy(() => import('./pages/AdminLogDailyJobs'));
const AdminAttendanceLogs = lazy(() => import('./pages/AdminAttendanceLogs'));
const AdminMapTracking = lazy(() => import('./pages/AdminMapTracking'));
const AdminProfile = lazy(() => import('./pages/AdminProfile'));
const AdminOvertime = lazy(() => import('./pages/AdminOvertime'));
const AdminOperationsHUD = lazy(() => import('./pages/AdminOperationsHUD'));
const AdminTravelExpenses = lazy(() => import('./pages/AdminTravelExpenses'));
const AdminPaymentCollection = lazy(() => import('./pages/AdminPaymentCollection'));
const AdminAppInbox = lazy(() => import('./pages/AdminAppInbox'));
const AdminAppCatalog = lazy(() => import('./pages/AdminAppCatalog'));
const AdminAppCustomers = lazy(() => import('./pages/AdminAppCustomers'));
const AdminAppDay = lazy(() => import('./pages/AdminAppDay'));

const PageLoader = () => (
  <div className="flex h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950">
    <div className="flex flex-col items-center space-y-3">
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-secondary dark:border-slate-800" />
      <span className="text-xs font-bold text-slate-400 animate-pulse">Loading ShineStaff...</span>
    </div>
  </div>
);

const queryClient = new QueryClient();

// Route Guard for logged in users
const ProtectedRoute: React.FC<{ children: React.ReactNode; allowedRole: 'admin' | 'worker' }> = ({
  children,
  allowedRole
}) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center space-y-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-350 border-t-secondary" />
          <p className="text-xs font-semibold text-slate-500 animate-pulse">Connecting to ShineStaff...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== allowedRole) {
    return <Navigate to={user.role === 'admin' ? '/admin/jobs' : '/worker'} replace />;
  }

  return <>{children}</>;
};

// Root Router Redirector
const RootRedirect: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center space-y-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-350 border-t-secondary" />
          <p className="text-xs font-semibold text-slate-500 animate-pulse">Connecting to ShineStaff...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={user.role === 'admin' ? '/admin/jobs' : '/worker'} replace />;
};

// Wrapper to attach the Admin Layout with company filter state
const AdminRouteWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [selectedCompany, setSelectedCompany] = useState<'All' | 'SofaShine' | 'CleanCruisers'>('All');

  // Clone child elements to pass selectedCompany filter prop
  const childrenWithProps = React.Children.map(children, child => {
    if (React.isValidElement(child)) {
      return React.cloneElement(child as React.ReactElement<any>, { companyFilter: selectedCompany });
    }
    return child;
  });

  return (
    <AdminLayout selectedCompany={selectedCompany} setSelectedCompany={setSelectedCompany}>
      {childrenWithProps}
    </AdminLayout>
  );
};

// Wrapper to attach worker portal page styling
const WorkerPortalWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <WorkerLayout>
      <div className="w-full">
        {children}
      </div>
    </WorkerLayout>
  );
};

const SocketListener: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [toast, setToast] = useState<{ message: string; visible: boolean } | null>(null);

  useEffect(() => {
    if (!user) return;

    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
    const socketUrl = apiUrl.replace('/api', '');
    
    console.log('Connecting to Socket.io at:', socketUrl);
    const socket = socketIO(socketUrl, {
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      console.log('Socket connected successfully with ID:', socket.id);
      socket.emit('subscribe', user.id);
    });

    socket.on('notification', (data: any) => {
      console.log('Received worker notification:', data);
      
      // Do NOT show in-app toast notification for NEW_JOB or NEW_VISIT type assignments
      if (data.type !== 'NEW_JOB' && data.type !== 'NEW_VISIT') {
        setToast({ message: data.message, visible: true });
      }

      window.dispatchEvent(new CustomEvent('socket-update', { detail: data }));

      if (data.type === 'NEW_JOB' || data.type === 'NEW_VISIT') {
        // Play premium arpeggio sound once when app is open in foreground
        try {
          const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContext) {
            const ctx = new AudioContext();
            const playNote = (freq: number, start: number, duration: number) => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.type = 'triangle';
              osc.frequency.setValueAtTime(freq, start);
              gain.gain.setValueAtTime(0, start);
              gain.gain.linearRampToValueAtTime(0.4, start + 0.05); // volume
              gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.start(start);
              osc.stop(start + duration);
            };
            const now = ctx.currentTime;
            // E5, G#5, B5, E6 sweet chimes arpeggio sweep
            playNote(659.25, now, 0.4);
            playNote(830.61, now + 0.12, 0.4);
            playNote(987.77, now + 0.24, 0.6);
            playNote(1318.51, now + 0.36, 0.8);
          }
        } catch (err) {
          console.log('Web Audio failed arpeggio:', err);
        }
      }

      // Do NOT trigger browser alert popups for NEW_JOB or NEW_VISIT type assignments
      if (data.type !== 'NEW_JOB' && data.type !== 'NEW_VISIT') {
        if ('Notification' in window) {
          if (Notification.permission === 'granted') {
            new Notification('ShineStaff Update', { body: data.message });
          } else if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(permission => {
              if (permission === 'granted') {
                new Notification('ShineStaff Update', { body: data.message });
              }
            });
          }
        }
      }
    });

    socket.on('adminNotification', (data: any) => {
      console.log('Received admin notification:', data);
      if (user.role === 'admin') {
        setToast({ message: data.message, visible: true });
        window.dispatchEvent(new CustomEvent('socket-update', { detail: data }));
        
        // Play admin arpeggio notification sound
        try {
          const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContext) {
            const ctx = new AudioContext();
            const playNote = (freq: number, start: number, duration: number) => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.type = 'triangle';
              osc.frequency.setValueAtTime(freq, start);
              gain.gain.setValueAtTime(0, start);
              gain.gain.linearRampToValueAtTime(0.35, start + 0.04);
              gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.start(start);
              osc.stop(start + duration);
            };
            const now = ctx.currentTime;
            const eventType = data.type;
            if (eventType === 'JOB_ACCEPTED') {
              playNote(659.25, now, 0.3); // E5
              playNote(830.61, now + 0.08, 0.3); // G#5
              playNote(987.77, now + 0.16, 0.5); // B5
            } else if (eventType === 'JOB_STARTED') {
              playNote(659.25, now, 0.3); // E5
              playNote(987.77, now + 0.12, 0.6); // B5
            } else if (eventType === 'JOB_COMPLETED') {
              playNote(659.25, now, 0.25);
              playNote(830.61, now + 0.08, 0.25);
              playNote(987.77, now + 0.16, 0.25);
              playNote(1318.51, now + 0.24, 0.5);
            } else if (eventType === 'MATERIAL_REQUEST_SUBMITTED') {
              // Special double-harmonic chime for urgent material requests
              playNote(523.25, now, 0.25); // C5
              playNote(659.25, now + 0.08, 0.25); // E5
              playNote(783.99, now + 0.16, 0.3); // G5
              playNote(1046.50, now + 0.24, 0.6); // C6
            } else {
              // Standard alert arpeggio
              playNote(587.33, now, 0.3);
            }
          }
        } catch (err) {
          console.log('Admin sound synthesis failed:', err);
        }
      }
    });

    socket.on('workerLocationUpdate', (data: any) => {
      if (user.role === 'admin') {
        window.dispatchEvent(new CustomEvent('worker-location-update', { detail: data }));
      }
    });

    // Background Geolocation Tracking for workers
    let locationInterval: any = null;
    let socketLocationInterval: any = null;

    if (user.role === 'worker') {
      const updateLocation = () => {
        if ('geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            async (position) => {
              const { latitude, longitude } = position.coords;
              try {
                await api.put(`/workers/${user.id}/location`, {
                  lat: latitude,
                  lng: longitude
                });
                console.log(`Worker DB live location updated: ${latitude}, ${longitude}`);
              } catch (err) {
                console.error('Failed to report live GPS coordinates:', err);
              }
            },
            (err) => {
              console.error('GPS Geolocation error:', err.message);
            },
            { enableHighAccuracy: true, timeout: 10000 }
          );
        }
      };

      // Run immediately on load
      updateLocation();

      // Track location database write every 30 seconds
      locationInterval = setInterval(updateLocation, 30000);

      // Emit high-frequency live GPS location over socket every 1 second
      socketLocationInterval = setInterval(() => {
        if ('geolocation' in navigator && socket) {
          navigator.geolocation.getCurrentPosition(
            (position) => {
              const { latitude, longitude } = position.coords;
              socket.emit('reportLocation', {
                workerId: user.id,
                lat: latitude,
                lng: longitude
              });
            },
            (err) => {
              console.error('Socket GPS error:', err.message);
            },
            { enableHighAccuracy: true, timeout: 950, maximumAge: 0 }
          );
        }
      }, 1000);
    }

    // Register Web Push Service Worker and subscribe
    const subscribeUserToPush = async (registration: ServiceWorkerRegistration) => {
      try {
        // The server's public push key (it lives in the server settings, not here).
        const publicVapidKey: string | null = (await api.get('/auth/push-key')).data?.key ?? null;
        if (!publicVapidKey) return; // push is off on this server
        
        const urlBase64ToUint8Array = (base64String: string) => {
          const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
          const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
          const rawData = window.atob(base64);
          const outputArray = new Uint8Array(rawData.length);
          for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
          }
          return outputArray;
        };

        const subscribeOptions = {
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicVapidKey)
        };

        let subscription = await registration.pushManager.getSubscription();
        // Made with an older key (the key was changed): the server can't reach it any more.
        if (subscription) {
          const had = subscription.options.applicationServerKey;
          const want = subscribeOptions.applicationServerKey;
          const same = had !== null && had.byteLength === want.byteLength &&
            new Uint8Array(had).every((v, i) => v === want[i]);
          if (!same) {
            await subscription.unsubscribe();
            subscription = null;
          }
        }
        if (!subscription) {
          subscription = await registration.pushManager.subscribe(subscribeOptions);
        }

        await api.post('/auth/subscribe-push', { subscription });
        console.log('Registered push subscription endpoint successfully.');
      } catch (err) {
        console.error('Failed to subscribe user to Web Push:', err);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then((registration) => {
          if ('Notification' in window) {
            if (Notification.permission === 'granted') {
              subscribeUserToPush(registration);
            } else if (Notification.permission !== 'denied') {
              Notification.requestPermission().then((permission) => {
                if (permission === 'granted') {
                  subscribeUserToPush(registration);
                }
              });
            }
          }
        })
        .catch((err) => {
          console.error('Service Worker registration failed:', err);
        });
    }

    return () => {
      socket.disconnect();
      if (locationInterval) {
        clearInterval(locationInterval);
      }
      if (socketLocationInterval) {
        clearInterval(socketLocationInterval);
      }
    };
  }, [user]);

  useEffect(() => {
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'NAVIGATE') {
        window.location.href = event.data.url;
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleServiceWorkerMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, []);

  useEffect(() => {
    if (toast?.visible) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  useEffect(() => {
  }, []);

  return (
    <>
      {children}

      {toast?.visible && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[99999] w-full max-w-sm px-4 pointer-events-none">
          <div className="glass-panel border border-secondary/35 dark:border-secondary/20 shadow-2xl p-4 rounded-2xl flex items-center space-x-3 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md pointer-events-auto">
            <div className="rounded-xl bg-gradient-to-tr from-secondary to-blue-500 p-2 text-white shadow-md">
              <Sparkles className="h-5 w-5 animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-[9px] font-bold text-secondary uppercase tracking-widest block">Real-time Alert</span>
              <p className="text-xs font-bold text-slate-800 dark:text-white mt-0.5 leading-snug break-words">
                {toast.message}
              </p>
            </div>
            <button 
              onClick={() => setToast(null)} 
              className="text-slate-400 hover:text-slate-650 dark:hover:text-slate-350 p-1 text-xs font-bold pointer-events-auto"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <SocketListener>
            <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Public Routes */}
              <Route path="/login" element={<Login />} />

              {/* Worker Routes (Mobile-first portal) */}
              <Route
                path="/worker"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerHome />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/jobs"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerJobs />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/attendance"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerAttendance />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/leaves"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerLeaves />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/salary"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerSalary />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/profile"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerProfile />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/qr"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerQR />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/worker/materials"
                element={
                  <ProtectedRoute allowedRole="worker">
                    <WorkerPortalWrapper>
                      <WorkerMaterials />
                    </WorkerPortalWrapper>
                  </ProtectedRoute>
                }
              />

              {/* Admin Routes (Desktop Management Panel) */}
              <Route
                path="/admin"
                element={<Navigate to="/admin/jobs" replace />}
              />
              <Route
                path="/admin/security-hub"
                element={<Navigate to="/admin/profile" replace />}
              />
              <Route
                path="/admin/dashboard"
                element={<Navigate to="/admin/profile" replace />}
              />
              <Route
                path="/admin/operations-hud"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminOperationsHUD companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/attendance-logs"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminAttendanceLogs companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/map-tracking"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminMapTracking companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/overtime"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminOvertime companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/admin/travel-expenses"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminTravelExpenses companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/payments"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminPaymentCollection />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/workers"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminWorkers companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/jobs"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminJobs companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/whatsapp-engagement"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminWhatsAppEngagement />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/materials"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminMaterials companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/salary"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminSalary companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/admin/reports"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminReports />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/database-backup"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminDatabaseBackup />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/audit-log"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminAuditLog />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/bi-dashboard"
                element={
                  <Navigate to="/admin/travel-expenses" replace />
                }
              />
              <Route
                path="/admin/log-daily-jobs"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminLogDailyJobs />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/app-inbox"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminAppInbox />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/app-day"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminAppDay />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/app-customers"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminAppCustomers />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/app-catalog"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminAppCatalog />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminLayout selectedCompany="All" setSelectedCompany={() => {}}>
                      <AdminSettings />
                    </AdminLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/profile"
                element={
                  <ProtectedRoute allowedRole="admin">
                    <AdminRouteWrapper>
                      <AdminDashboard companyFilter="All" />
                    </AdminRouteWrapper>
                  </ProtectedRoute>
                }
              />

              {/* Default catch-all redirect */}
              <Route path="*" element={<RootRedirect />} />
            </Routes>
            </Suspense>
          </BrowserRouter>
          </SocketListener>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;

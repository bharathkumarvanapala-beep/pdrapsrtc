import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BusFront,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  Radio,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  apiRequest,
  clearAuthSession,
  createDemoSession,
  fetchAssistanceRequests,
  fetchAuthStatus,
  fetchCrewMe,
  fetchNotifications,
  fetchSosAlerts,
  loginAccount,
  logoutAccount,
  onAuthChange,
  readActiveToken,
  readActiveUser,
  readDemoToken,
} from '../../lib/api.js';
import { getDemoSocket, resetSocketAuth } from '../../lib/socket.js';

export const DUTY_STATUS_OPTIONS = [
  { value: 'on_duty', label: 'On Duty (Checked In)' },
  { value: 'break', label: 'On Break' },
  { value: 'off_duty', label: 'Off Duty (Checked Out)' },
  { value: 'leave', label: 'On Leave' },
];

export const SHIFT_OPTIONS = ['Morning', 'Afternoon', 'Night', 'General'];
export const INCIDENT_TYPES = ['breakdown', 'delay', 'safety', 'traffic', 'other'];
export const INCIDENT_SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const ASSISTANCE_STATUSES = ['open', 'acknowledged', 'in_progress', 'resolved'];
export const LOST_PROPERTY_STATUSES = ['found_by_crew', 'at_depot', 'claimed', 'closed'];
export const SOS_PRESETS = [
  'Vehicle breakdown on ghat road — assistance required',
  'Medical emergency onboard — ambulance support requested',
  'Roadblock / landslide obstructing corridor',
  'Passenger safety disturbance — depot / police coordination needed',
];

export function titleCase(value = '') {
  return String(value)
    .replaceAll('_', ' ')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString([], {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function readCrewToken() {
  const direct = readDemoToken('crew');
  if (direct) return direct;
  const activeUser = readActiveUser('crew');
  if (activeUser?.role === 'crew') return readActiveToken('crew');
  return '';
}

export function CrewStatusPill({ status, label }) {
  const normalized = String(status || 'unknown').toLowerCase();
  const mappedClass =
    normalized === 'on-time' || normalized === 'active' || normalized === 'on_duty' || normalized === 'completed' || normalized === 'resolved'
      ? normalized === 'active'
        ? 'on-time'
        : normalized
      : normalized === 'delayed' || normalized === 'break' || normalized === 'high'
        ? 'delayed'
        : normalized === 'critical' || normalized === 'cancelled' || normalized === 'off_duty'
          ? normalized
          : normalized === 'boarding' || normalized === 'in_progress' || normalized === 'acknowledged' || normalized === 'dispatched' || normalized === 'found_by_crew' || normalized === 'at_depot'
            ? normalized
            : 'monitoring';

  return (
    <span className={`status-pill ${mappedClass}`}>
      <i />
      {label || titleCase(status || 'unknown')}
    </span>
  );
}

export function useCrewAuth() {
  const [token, setToken] = useState(() => readCrewToken());
  const [user, setUser] = useState(() => readActiveUser('crew'));
  const [demoProfiles, setDemoProfiles] = useState([]);
  const [selectedProfileId, setSelectedProfileId] = useState('crew-01');
  const [authBusy, setAuthBusy] = useState(false);

  const sync = useCallback(() => {
    setToken(readCrewToken());
    setUser(readActiveUser('crew'));
  }, []);

  useEffect(() => onAuthChange(sync), [sync]);

  useEffect(() => {
    let active = true;
    apiRequest('/auth/demo-profiles')
      .then((res) => {
        if (!active) return;
        const profiles = res?.data?.crew ?? [];
        setDemoProfiles(profiles);
        if (profiles.length && !profiles.some((p) => p.id === selectedProfileId)) {
          setSelectedProfileId(profiles[0].id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedProfileId]);

  const signInDemo = useCallback(
    async (profileIdOverride) => {
      setAuthBusy(true);
      try {
        const session = await createDemoSession('crew', profileIdOverride || selectedProfileId || undefined);
        resetSocketAuth('crew');
        sync();
        return session;
      } finally {
        setAuthBusy(false);
      }
    },
    [selectedProfileId, sync],
  );

  const signInCredentials = useCallback(
    async (email, password) => {
      setAuthBusy(true);
      try {
        const session = await loginAccount({ email, password });
        if (session?.user?.role && session.user.role !== 'crew') {
          clearAuthSession(session.user.role);
          throw new Error(`Account role is "${session.user.role}", not "crew".`);
        }
        resetSocketAuth('crew');
        sync();
        return session;
      } finally {
        setAuthBusy(false);
      }
    },
    [sync],
  );

  const signOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await logoutAccount('crew');
      sync();
    } finally {
      setAuthBusy(false);
    }
  }, [sync]);

  return {
    token,
    user,
    demoProfiles,
    selectedProfileId,
    setSelectedProfileId,
    authBusy,
    signInDemo,
    signInCredentials,
    signOut,
  };
}

export function useCrewContext(token) {
  const [context, setContext] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [assistance, setAssistance] = useState([]);
  const [sosAlerts, setSosAlerts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!token) {
      setContext(null);
      setNotifications([]);
      setAssistance([]);
      setSosAlerts([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [meRes, notifRes, assistRes, sosRes] = await Promise.allSettled([
        fetchCrewMe(token),
        fetchNotifications(token),
        fetchAssistanceRequests({}, token),
        fetchSosAlerts({}, token),
      ]);
      if (meRes.status === 'fulfilled') {
        setContext(meRes.value?.data ?? null);
      } else {
        setError(meRes.reason?.message || 'Could not load crew assignment.');
      }
      if (notifRes.status === 'fulfilled') setNotifications(notifRes.value?.data ?? []);
      if (assistRes.status === 'fulfilled') setAssistance(assistRes.value?.data ?? []);
      if (sosRes.status === 'fulfilled') setSosAlerts(sosRes.value?.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = getDemoSocket('crew');
    const onRefresh = () => {
      void refresh();
    };
    const onPositions = (message) => {
      const updates = message?.positions ?? [];
      setContext((current) => {
        if (!current?.bus?._id) return current;
        const match = updates.find((item) => String(item.busId) === String(current.bus._id));
        if (!match) return current;
        return {
          ...current,
          gpsSource: match.gpsSource ?? current.gpsSource,
          bus: {
            ...current.bus,
            location: match.location ?? current.bus.location,
            speedKph: match.speedKph ?? current.bus.speedKph,
            status: match.status ?? current.bus.status,
          },
        };
      });
    };

    socket.on('demo:data-updated', onRefresh);
    socket.on('notification:new', onRefresh);
    socket.on('assistance:new', onRefresh);
    socket.on('sos:alert', onRefresh);
    socket.on('sos:updated', onRefresh);
    socket.on('fleet:positions', onPositions);
    socket.connect();

    return () => {
      socket.off('demo:data-updated', onRefresh);
      socket.off('notification:new', onRefresh);
      socket.off('assistance:new', onRefresh);
      socket.off('sos:alert', onRefresh);
      socket.off('sos:updated', onRefresh);
      socket.off('fleet:positions', onPositions);
      socket.disconnect();
    };
  }, [refresh, token]);

  return {
    context,
    setContext,
    notifications,
    setNotifications,
    assistance,
    sosAlerts,
    loading,
    error,
    setError,
    refresh,
  };
}

export function CrewAuthGate({ auth, onSignedIn, title = 'Crew Operational Sign-In' }) {
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [mode, setMode] = useState('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => {
        const enabled = Boolean(res?.data?.demoAuthEnabled);
        setDemoAuthEnabled(enabled);
        setMode(enabled ? 'demo' : 'credentials');
      })
      .catch(() => {});
  }, []);

  if (auth.token) return null;

  async function handleDemoSignIn() {
    setAuthError('');
    try {
      await auth.signInDemo(auth.selectedProfileId);
      onSignedIn?.();
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleCredentialSignIn(event) {
    event.preventDefault();
    setAuthError('');
    try {
      await auth.signInCredentials(email, password);
      onSignedIn?.();
    } catch (err) {
      setAuthError(err.message);
    }
  }

  return (
    <div className="panel" style={{ marginBottom: 15 }}>
      <div className="panel-heading" style={{ marginBottom: 12 }}>
        <div>
          <h2>{title}</h2>
          <p>
            {demoAuthEnabled
              ? 'Select a demonstration crew profile (Vijayawada, Visakhapatnam, or Paderu Ghat) or sign in with crew credentials.'
              : 'Sign in with your crew staff credentials provisioned in the Admin portal.'}
          </p>
        </div>
        <span className="status-pill monitoring">
          <i /> {demoAuthEnabled ? 'DEMO AUTH' : 'STAFF AUTH'}
        </span>
      </div>

      <div className="auth-tabs">
        {demoAuthEnabled && (
          <button
            type="button"
            className={`auth-tab ${mode === 'demo' ? 'active' : ''}`}
            onClick={() => setMode('demo')}
          >
            <UserCheck size={14} /> Demo Crew Roster
          </button>
        )}
        <button
          type="button"
          className={`auth-tab ${mode === 'credentials' ? 'active' : ''}`}
          onClick={() => setMode('credentials')}
        >
          <KeyRound size={14} /> Crew Account Login
        </button>
      </div>

      {authError && (
        <div className="inline-alert error">
          <span>{authError}</span>
          <button type="button" onClick={() => setAuthError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      {mode === 'demo' ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label className="form-field" style={{ flex: '1 1 260px' }}>
            Crew Duty Profile (Employee ID · Name · Role)
            <select
              value={auth.selectedProfileId}
              onChange={(event) => auth.setSelectedProfileId(event.target.value)}
            >
              {auth.demoProfiles.length ? (
                auth.demoProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.employeeCode} · {profile.displayName} ({titleCase(profile.role)})
                  </option>
                ))
              ) : (
                <>
                  <option value="crew-01">DEMO-101 · Demo Driver One (Driver)</option>
                  <option value="crew-08">DEMO-PDR-108 · Paderu Ghat Driver (Driver)</option>
                  <option value="crew-09">DEMO-PDR-109 · Paderu Ghat Conductor (Conductor)</option>
                </>
              )}
            </select>
          </label>
          <button
            type="button"
            className="button button-primary"
            style={{ height: 36 }}
            disabled={auth.authBusy}
            onClick={handleDemoSignIn}
          >
            <LogIn size={15} /> {auth.authBusy ? 'Signing in…' : 'Sign in to Crew Portal'}
          </button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleCredentialSignIn}>
          <div className="auth-row">
            <label className="form-field">
              Crew Email
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="crew@apsrtc-demo.local"
              />
            </label>
            <label className="form-field">
              Password
              <input
                type="password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter password"
              />
            </label>
          </div>
          <div>
            <button type="submit" className="button button-primary" disabled={auth.authBusy}>
              <LogIn size={15} /> {auth.authBusy ? 'Signing in…' : 'Sign in with Credentials'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function CrewIdentityStrip({ auth, crew, depot, onRefresh, refreshing }) {
  if (!auth.token) return null;
  return (
    <div className="panel profile-summary-bar" style={{ padding: '12px 15px' }}>
      <div className="profile-demo" style={{ margin: 0, padding: 0, border: 0 }}>
        <div className="profile-avatar">
          {(crew?.displayName || auth.user?.displayName || 'CR').slice(0, 2).toUpperCase()}
        </div>
        <div>
          <strong style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {crew?.displayName || auth.user?.displayName || 'Crew Member'}
            <span className="pnr-badge">{crew?.employeeCode || 'CREW'}</span>
            {crew?.dutyStatus && <CrewStatusPill status={crew.dutyStatus} />}
          </strong>
          <span>
            Role: {titleCase(crew?.role || 'driver')} · Depot: {depot?.name || crew?.depotId || 'Unassigned'} · Shift: {crew?.shift || 'Morning'}
          </span>
        </div>
      </div>
      <div className="profile-quick-links">
        {onRefresh && (
          <button type="button" className="button button-secondary" disabled={refreshing} onClick={onRefresh}>
            Refresh
          </button>
        )}
        <button type="button" className="button button-secondary" disabled={auth.authBusy} onClick={() => void auth.signOut()}>
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </div>
  );
}

export function CrewSafetyNotice({ gpsSource }) {
  return (
    <div className="demo-banner" style={{ marginTop: 14, marginBottom: 0 }}>
      <div className="demo-banner-icon">
        <Sparkles size={15} />
      </div>
      <div>
        <strong>Stationary use & demonstration notice</strong>
        <span>
          Operate forms only while the vehicle is safely parked. GPS feed:{' '}
          {gpsSource === 'crew-gps' ? 'crew-gps (device ping)' : 'simulated'} · No official APSRTC OPRS/dispatch systems connected.
        </span>
      </div>
    </div>
  );
}

export function CrewSosBanner({ alerts = [] }) {
  const active = alerts.filter((item) => item.status === 'active');
  if (!active.length) return null;
  return (
    <div className="sos-banner">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <ShieldAlert size={18} />
        <div>
          <strong style={{ fontSize: 11, display: 'block' }}>
            {active.length} Active Crew/Passenger SOS Alert{active.length > 1 ? 's' : ''}
          </strong>
          <span style={{ fontSize: 9 }}>
            Latest: {active[0].reference} — {active[0].message}
          </span>
        </div>
      </div>
      <CrewStatusPill status="active" label="ACTIVE SOS" />
    </div>
  );
}

export { AlertTriangle, BusFront, CheckCircle2, Radio };

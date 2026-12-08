import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, LogIn, LogOut, ShieldAlert, Sparkles, X } from 'lucide-react';
import {
  clearAuthSession,
  createDemoSession,
  fetchAuthStatus,
  loginAccount,
  logoutAccount,
  onAuthChange,
  readActiveToken,
  readActiveUser,
  readDemoToken,
} from '../../lib/api.js';

export const BUS_TYPES = ['Pallevelugu', 'Express', 'Ultra Deluxe', 'Super Luxury', 'Metro Express', 'Indra'];
export const BUS_STATUSES = ['active', 'delayed', 'maintenance', 'offline'];
export const TRIP_STATUSES = ['scheduled', 'boarding', 'in_progress', 'completed', 'delayed', 'cancelled'];
export const CREW_ROLES = ['driver', 'conductor', 'supervisor'];
export const CREW_DUTY_STATUSES = ['on_duty', 'break', 'off_duty', 'leave'];
export const CREW_SHIFTS = ['Morning', 'Afternoon', 'Night', 'General'];
export const COMPLAINT_STATUSES = ['received', 'reviewing', 'resolved'];
export const INCIDENT_TYPES = ['delay', 'breakdown', 'safety', 'traffic', 'other'];
export const INCIDENT_SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const INCIDENT_STATUSES = ['open', 'monitoring', 'closed'];
export const SOS_STATUSES = ['active', 'acknowledged', 'dispatched', 'resolved'];
export const NOTIFICATION_TYPES = ['info', 'delay', 'advisory', 'sos', 'system'];
export const NOTIFICATION_ROLES = ['all', 'passenger', 'crew', 'admin', 'intelligence'];
export const FACILITY_OPTIONS = [
  'Waiting Hall',
  'Drinking Water',
  'Restrooms',
  'Ticket Counter',
  'Food Stall',
  'Cloak Room',
  'Wheelchair Access',
  'CCTV',
];
export const ACCESSIBILITY_OPTIONS = [
  'Ramp',
  'Tactile Path',
  'Priority Seating',
  'Audio Announcements',
  'Low-Floor Boarding',
];
export const AMENITY_OPTIONS = [
  'AC',
  'Pushback Seats',
  'Wi-Fi',
  'USB Charging',
  'Luggage Rack',
  'Wheelchair Ramp',
  'CCTV',
];

export function titleCase(value = '') {
  return String(value).replaceAll('_', ' ').replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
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

export function toDatetimeLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseCsvList(text) {
  if (Array.isArray(text)) return text.map((item) => String(item).trim()).filter(Boolean);
  return String(text ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function toCsvList(arr) {
  return Array.isArray(arr) ? arr.join(', ') : String(arr ?? '');
}

export function useAdminAuth() {
  const readToken = () => readDemoToken('admin') || (readActiveUser('admin')?.role === 'admin' ? readActiveToken('admin') : '');
  const [token, setToken] = useState(readToken);
  const [user, setUser] = useState(() => readActiveUser('admin'));
  const [authBusy, setAuthBusy] = useState(false);

  const sync = useCallback(() => {
    setToken(readToken());
    setUser(readActiveUser('admin'));
  }, []);

  useEffect(() => onAuthChange(sync), [sync]);

  const signInDemo = useCallback(async () => {
    setAuthBusy(true);
    try {
      const session = await createDemoSession('admin');
      sync();
      return session;
    } finally {
      setAuthBusy(false);
    }
  }, [sync]);

  const signInCredentials = useCallback(async (email, password) => {
    setAuthBusy(true);
    try {
      const session = await loginAccount({ email, password });
      if (session?.user?.role && session.user.role !== 'admin') {
        clearAuthSession(session.user.role);
        throw new Error(`Account role is "${session.user.role}", not "admin".`);
      }
      sync();
      return session;
    } finally {
      setAuthBusy(false);
    }
  }, [sync]);

  const signOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await logoutAccount('admin');
      clearAuthSession('admin');
      sync();
    } finally {
      setAuthBusy(false);
    }
  }, [sync]);

  return { token, user, authBusy, signInDemo, signInCredentials, signOut };
}

export function AdminAuthGate({ auth, onSignedIn, title = 'Admin authorization required' }) {
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [showCredentials, setShowCredentials] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => {
        const enabled = Boolean(res?.data?.demoAuthEnabled);
        setDemoAuthEnabled(enabled);
        setShowCredentials(!enabled);
      })
      .catch(() => {});
  }, []);

  if (auth.token) return null;

  async function handleDemo() {
    setLocalError('');
    try {
      await auth.signInDemo();
      onSignedIn?.('Signed in to the local admin demo workspace. This is not an official APSRTC account.');
    } catch (err) {
      setLocalError(err.message);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    setLocalError('');
    try {
      await auth.signInCredentials(email, password);
      onSignedIn?.('Signed in as administrator.');
    } catch (err) {
      setLocalError(err.message);
    }
  }

  return (
    <div className="panel" style={{ marginBottom: 16, borderColor: '#d7e8e3', background: '#f6fbf9' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'grid', gap: 4 }}>
          <strong style={{ fontSize: 12, color: '#1b3b47', display: 'flex', alignItems: 'center', gap: 6 }}>
            <KeyRound size={15} color="#0d9584" /> {title}
          </strong>
          <span style={{ fontSize: 10, color: '#6b7e86' }}>
            Admin write, crew, booking, SOS, and notification endpoints require an administrator token.
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {demoAuthEnabled && (
            <button type="button" className="button button-primary" onClick={handleDemo} disabled={auth.authBusy}>
              <LogIn size={14} /> {auth.authBusy ? 'Signing in…' : 'Demo Admin Sign-in'}
            </button>
          )}
          <button
            type="button"
            className="button"
            style={{ background: '#fff', border: '1px solid #d7e4e7', color: '#274552' }}
            onClick={() => setShowCredentials((v) => !v)}
          >
            {showCredentials ? 'Hide credentials form' : 'Sign in with email'}
          </button>
        </div>
      </div>

      {showCredentials && (
        <form onSubmit={handleLogin} className="module-form" style={{ marginTop: 12, marginBottom: 0 }}>
          <label className="form-field">
            Admin email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" />
          </label>
          <label className="form-field">
            Password
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
          </label>
          <button type="submit" className="button button-primary form-submit" disabled={auth.authBusy}>
            <LogIn size={14} /> Sign in
          </button>
        </form>
      )}

      {localError && (
        <div className="inline-alert error" style={{ marginBottom: 0 }}>
          <AlertCircle size={14} />
          <span>{localError}</span>
        </div>
      )}
    </div>
  );
}

export function AdminAlerts({ error, notice, onClearError, onClearNotice }) {
  return (
    <>
      {error && (
        <div className="inline-alert error" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
          {onClearError && (
            <button type="button" onClick={onClearError} aria-label="Dismiss error">
              ×
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="inline-alert success" role="status">
          <CheckCircle2 size={15} />
          <span>{notice}</span>
          {onClearNotice && (
            <button type="button" onClick={onClearNotice} aria-label="Dismiss notice">
              ×
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function DemoNoticeBanner({ text = 'Demonstration control centre. All GPS positions, bookings, and fleet records are illustrative local data — not official APSRTC systems.', auth }) {
  return (
    <div className="demo-banner" style={{ justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div className="demo-banner-icon"><Sparkles size={16} /></div>
        <div>
          <strong>Demonstration environment · Simulated GPS</strong>
          <span>{text}</span>
        </div>
      </div>
      {auth?.token && (
        <button
          type="button"
          className="button"
          style={{ background: '#fff', border: '1px solid #eadcc0', color: '#6b552a', fontSize: 9, height: 28 }}
          onClick={() => void auth.signOut()}
          title="Sign out of admin session"
        >
          <LogOut size={12} /> Sign out
        </button>
      )}
    </div>
  );
}

export function AdminStatusPill({ status }) {
  const normalized = String(status ?? '').toLowerCase();
  let tone = 'monitoring';
  if (['active', 'on_duty', 'on-duty', 'confirmed', 'completed', 'resolved', 'closed', 'checked_in', 'true'].includes(normalized)) {
    tone = 'on-time';
  } else if (['delayed', 'maintenance', 'reviewing', 'break', 'boarding', 'acknowledged', 'dispatched', 'medium'].includes(normalized)) {
    tone = 'delayed';
  }
  const critical = ['offline', 'cancelled', 'open', 'high', 'critical', 'received', 'false'].includes(normalized);
  const customStyle = critical
    ? { color: '#a83c32', background: '#fdeceb' }
    : undefined;

  return (
    <span className={`status-pill ${tone}`} style={customStyle}>
      <i />
      {titleCase(normalized || 'unknown')}
    </span>
  );
}

export function AdminModal({ open, title, subtitle, onClose, width = 680, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(17, 42, 56, 0.52)',
        display: 'grid',
        placeItems: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: width,
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#fff',
          borderRadius: 12,
          border: '1px solid #e2ecef',
          boxShadow: '0 18px 46px rgba(15, 38, 52, 0.24)',
          padding: '20px 22px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14, borderBottom: '1px solid #eef2f4', paddingBottom: 12 }}>
          <div>
            <h2 style={{ font: '700 16px Manrope, sans-serif', color: '#172e3a', margin: 0 }}>{title}</h2>
            {subtitle && <p style={{ fontSize: 10, color: '#7d8c93', margin: '4px 0 0' }}>{subtitle}</p>}
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SosBanner({ alerts = [], onAction }) {
  const active = alerts.filter((item) => item.status === 'active');
  if (!active.length) return null;
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '11px 14px',
        borderRadius: 9,
        marginBottom: 14,
        background: '#fff1f0',
        border: '1px solid #f4c3be',
        color: '#8f2922',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <ShieldAlert size={18} />
        <div style={{ display: 'grid', gap: 2 }}>
          <strong style={{ fontSize: 11 }}>{active.length} active SOS alert{active.length > 1 ? 's' : ''} requiring attention</strong>
          <span style={{ fontSize: 9 }}>
            Latest: {active[0].reference} ({titleCase(active[0].reporterRole)}) — {active[0].message}
          </span>
        </div>
      </div>
      {onAction && (
        <button
          type="button"
          className="button"
          style={{ background: '#b4352c', color: '#fff', height: 30, fontSize: 9 }}
          onClick={onAction}
        >
          Review SOS alerts
        </button>
      )}
    </div>
  );
}

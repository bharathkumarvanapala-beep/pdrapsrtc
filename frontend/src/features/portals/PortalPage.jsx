import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Construction,
  LoaderCircle,
  LogIn,
  MapPin,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest, createDemoSession, readActiveToken, readDemoToken } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import LiveTracking from './LiveTracking.jsx';

const endpointByPath = {
  '/admin/buses': '/buses',
  '/admin/depots': '/depots',
  '/admin/routes': '/routes',
  '/admin/stops': '/stops',
  '/admin/trips': '/trips',
  '/admin/crew': '/crew',
  '/admin/bookings': '/bookings',
  '/admin/complaints': '/complaints',
  '/admin/incidents': '/incidents',
  '/admin/reports': '/analytics/overview',
  '/crew/assigned-bus': '/crew/me',
  '/crew/active-trip': '/crew/me',
  '/crew/gps-status': '/simulation/status',
  '/crew/operations': '/crew/trips',
  '/crew/report-delay': '/crew/me',
  '/crew/report-incident': '/incidents',
  '/crew/safety': '/sos',
  '/passenger/profile': '/passenger/me',
  '/passenger/complaints': '/passenger/complaints',
  '/intelligence/eta-analytics': '/eta',
  '/intelligence/delay-analysis': '/analytics/delays',
  '/intelligence/route-performance': '/analytics/routes',
  '/intelligence/historical-data': '/analytics/history',
  '/intelligence/anomaly-detection': '/analytics/anomalies',
};

const roleForPortal = { crew: 'crew', administration: 'admin', intelligence: 'intelligence' };

function recordsOf(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  if (payload?.data && typeof payload.data === 'object') {
    return Object.entries(payload.data).map(([key, value]) => ({
      _id: key,
      metric: key,
      ...(typeof value === 'object' && value !== null ? value : { value }),
    }));
  }
  return [];
}

function titleCase(value = '') {
  return String(value).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatCell(key, value) {
  if (key === 'nextBuses' && Array.isArray(value)) {
    return value.length
      ? value.map((bus) => `${bus.busNumber} · ~${bus.etaMinutes} min`).join(' / ')
      : 'No active sample services';
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.join(', ');
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '—');
}

function KeyValueTable({ rows }) {
  if (!rows.length) {
    return (
      <div className="empty-state">
        <MapPin size={20} />
        <strong>No records to show</strong>
        <span>Try refreshing or open the dedicated portal workspace module.</span>
      </div>
    );
  }
  const hidden = new Set([
    '_id',
    '__v',
    'path',
    'location',
    'createdAt',
    'updatedAt',
    'actualDeparture',
    'scheduledDeparture',
    'estimatedArrival',
  ]);
  const visibleKeys = [...new Set(rows.flatMap((row) => Object.keys(row)).filter((key) => !hidden.has(key)))].slice(0, 6);

  return (
    <div className="module-table-wrap">
      <table>
        <thead>
          <tr>
            {visibleKeys.map((key) => (
              <th key={key}>{key === 'nextBuses' ? 'Next sample buses' : titleCase(key)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row._id ?? row.id ?? index}>
              {visibleKeys.map((key) => (
                <td key={key}>{formatCell(key, row[key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PortalPage({ portal, item }) {
  const Icon = item.icon;
  const role = portal.id === 'passenger' ? 'passenger' : roleForPortal[portal.id];
  const [token, setToken] = useState(() => (role ? readDemoToken(role) || readActiveToken(role) : ''));
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const path = item.path;
  const endpoint = endpointByPath[path];
  const needsLogin =
    portal.id === 'administration' ||
    (portal.id === 'crew' && path !== '/crew/gps-status') ||
    (portal.id === 'passenger' && ['/passenger/profile', '/passenger/complaints'].includes(path));

  // Reset transient state when navigating between sub-routes
  useEffect(() => {
    setPayload(null);
    setError('');
    setNotice('');
    setToken(role ? readDemoToken(role) || readActiveToken(role) : '');
  }, [path, role]);

  const load = useCallback(async () => {
    if (!endpoint || (needsLogin && !token)) return;
    setLoading(true);
    setError('');
    try {
      setPayload(await apiRequest(endpoint, { token }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [endpoint, needsLogin, token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!endpoint || (needsLogin && !token)) return undefined;
    const socket = getDemoSocket(role);
    const refreshCurrentData = () => void load();
    socket.on('demo:data-updated', refreshCurrentData);
    socket.connect();
    return () => {
      socket.off('demo:data-updated', refreshCurrentData);
      socket.disconnect();
    };
  }, [endpoint, load, needsLogin, role, token]);

  async function signIn() {
    try {
      const session = await createDemoSession(role);
      setToken(session.token);
      setNotice(`Signed in to the local ${role} demo workspace. This is not an APSRTC account.`);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (path === '/admin/live-fleet') {
    return (
      <div className="module-page">
        <div className="eyebrow">
          <span className="eyebrow-line" />
          {portal.label.toUpperCase()} PORTAL
        </div>
        <LiveTracking title={item.label} preferredRole="admin" />
      </div>
    );
  }

  const rows = recordsOf(payload);
  const currentIndex = portal.items.findIndex((entry) => entry.path === path);
  const nextItem = currentIndex >= 0 && portal.items.length > 1
    ? portal.items[(currentIndex + 1) % portal.items.length]
    : null;

  return (
    <div className="module-page">
      <div className="eyebrow">
        <span className="eyebrow-line" />
        {portal.label.toUpperCase()} PORTAL
      </div>
      <div className="module-card module-data-card">
        <div className={`module-icon ${portal.accent}`}>
          <Icon size={24} />
        </div>
        <div className="module-kicker">
          <Construction size={14} /> {endpoint ? 'CONNECTED DEMO WORKFLOW' : 'PORTAL WORKSPACE'}
        </div>
        <div className="module-title-row">
          <div>
            <h1>{item.label}</h1>
            <p>View demonstration records for this {portal.label.toLowerCase()} section.</p>
          </div>
          {endpoint && (!needsLogin || token) && (
            <button
              type="button"
              className="icon-button"
              onClick={() => void load()}
              aria-label="Refresh data"
              disabled={loading}
            >
              <RefreshCw size={16} />
            </button>
          )}
        </div>

        {needsLogin && !token && (
          <div className="login-callout">
            <div>
              <strong>Sign in to the local demo workspace</strong>
              <span>This creates a short-lived demo JWT on this device. It does not authenticate with APSRTC.</span>
            </div>
            <button type="button" className="button button-primary" onClick={signIn}>
              <LogIn size={15} /> Demo sign in
            </button>
          </div>
        )}

        {error && (
          <div className="inline-alert error">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}
        {notice && (
          <div className="inline-alert success">
            <CheckCircle2 size={15} />
            <span>{notice}</span>
          </div>
        )}

        {payload && <KeyValueTable rows={rows} />}
        {loading && (
          <div className="loading-row">
            <LoaderCircle size={16} className="spin" /> Loading demonstration data…
          </div>
        )}

        <div className="module-note">
          <Sparkles size={16} />
          <span>Demonstration environment. No official APSRTC systems are connected. GPS locations are simulated.</span>
        </div>

        <Link className="module-back" to={portal.base}>
          <ArrowLeft size={15} /> Back to {portal.label} overview
        </Link>
      </div>

      {nextItem && (
        <Link className="module-next" to={nextItem.path} style={{ textDecoration: 'none' }}>
          <div>
            <small>NEXT SECTION</small>
            <strong>{nextItem.label}</strong>
          </div>
          <ArrowRight size={17} />
        </Link>
      )}
    </div>
  );
}

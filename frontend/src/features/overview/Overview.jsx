import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BusFront,
  Clock3,
  MapPin,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { weeklyService } from '../../data/demo.js';
import { apiRequest, fetchAnalytics, fetchFleet, fetchSosAlerts, readActiveToken } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import MapShell from '../../components/MapShell.jsx';
import PassengerHome from '../passenger/PassengerHome.jsx';
import { AdminAuthGate, SosBanner, useAdminAuth } from '../admin/adminShared.jsx';

const iconMap = { bus: BusFront, clock: Clock3, route: MapPin, alert: ShieldAlert };
const fallbackStats = [
  { label: 'Buses in service', value: '—', icon: 'bus', tone: 'green', change: 'Illustrative sample fleet' },
  { label: 'On-time services', value: '—', icon: 'clock', tone: 'teal', change: 'Illustrative indicator' },
  { label: 'Active routes', value: '—', icon: 'route', tone: 'blue', change: 'Sample network' },
  { label: 'Open alerts', value: '—', icon: 'alert', tone: 'amber', change: 'Demo incidents' },
];

const overviewTarget = {
  passenger: '/passenger/routes',
  crew: '/crew/active-trip',
  administration: '/admin/reports',
  intelligence: '/intelligence/delay-analysis',
};
const fleetTarget = {
  passenger: '/passenger/tracking',
  crew: '/crew/assigned-bus',
  administration: '/admin/live-fleet',
  intelligence: '/intelligence/route-performance',
};
const serviceTarget = {
  passenger: '/passenger/routes',
  crew: '/crew/active-trip',
  administration: '/admin/routes',
  intelligence: '/intelligence/route-performance',
};

export default function Overview({ portal }) {
  const navigate = useNavigate();
  const adminAuth = useAdminAuth();
  const [summary, setSummary] = useState(null);
  const [historyData, setHistoryData] = useState([]);
  const [fleet, setFleet] = useState([]);
  const [stops, setStops] = useState([]);
  const [sosAlerts, setSosAlerts] = useState([]);
  const [days, setDays] = useState(7);
  const [clock, setClock] = useState(() => new Date());
  const [apiState, setApiState] = useState('loading');
  const [bannerVisible, setBannerVisible] = useState(true);

  const preferredRole = portal.id === 'administration' ? 'admin' : portal.id;

  const loadSummary = useCallback(async () => {
    const token = readActiveToken(preferredRole);
    try {
      const [overviewRes, historyRes, fleetRes, stopsRes] = await Promise.allSettled([
        fetchAnalytics('overview', { days }, token),
        fetchAnalytics('history', { days }, token),
        fetchFleet(),
        apiRequest('/stops'),
      ]);

      if (overviewRes.status === 'fulfilled' && overviewRes.value?.data) {
        setSummary(overviewRes.value.data);
      }
      if (historyRes.status === 'fulfilled' && Array.isArray(historyRes.value?.data) && historyRes.value.data.length) {
        setHistoryData(historyRes.value.data);
      }
      if (fleetRes.status === 'fulfilled') {
        setFleet(fleetRes.value?.data ?? []);
      }
      if (stopsRes.status === 'fulfilled') {
        setStops((stopsRes.value?.data ?? []).slice(0, 18));
      }

      if (portal.id === 'administration' && adminAuth.token) {
        const sosRes = await fetchSosAlerts({}, adminAuth.token).catch(() => null);
        if (sosRes?.data) setSosAlerts(sosRes.data);
      } else {
        setSosAlerts([]);
      }

      const anySuccess = [overviewRes, fleetRes].some((res) => res.status === 'fulfilled');
      setApiState(anySuccess ? 'connected' : 'offline');
    } catch {
      setApiState('offline');
    }
  }, [adminAuth.token, days, portal.id, preferredRole]);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (portal.id === 'passenger') return undefined;
    const socket = getDemoSocket(preferredRole);
    const onPositions = (message) => {
      const updates = new Map((message.positions ?? []).map((bus) => [String(bus.busId), bus]));
      setFleet((current) =>
        current.map((bus) => (updates.has(String(bus._id)) ? { ...bus, ...updates.get(String(bus._id)), _id: bus._id } : bus)),
      );
    };
    socket.on('demo:data-updated', loadSummary);
    socket.on('sos:alert', loadSummary);
    socket.on('fleet:positions', onPositions);
    socket.connect();
    void loadSummary();
    return () => {
      socket.off('demo:data-updated', loadSummary);
      socket.off('sos:alert', loadSummary);
      socket.off('fleet:positions', onPositions);
      socket.disconnect();
    };
  }, [loadSummary, portal.id, preferredRole]);

  const chartSeries = useMemo(() => {
    if (historyData.length) {
      return historyData.map((entry) => ({
        day: entry.day ?? entry.label ?? entry.date ?? 'Day',
        onTime: entry.onTimePercent ?? entry.onTime ?? 90,
        delayed: Math.max(0, 100 - (entry.onTimePercent ?? entry.onTime ?? 90)),
        completedTrips: entry.completedTrips ?? 0,
      }));
    }
    return weeklyService;
  }, [historyData]);

  if (portal.id === 'passenger') return <PassengerHome />;

  const stats = summary
    ? [
        { label: 'Buses in service', value: summary.fleet?.active?.toLocaleString() ?? '0', icon: 'bus', tone: 'green', change: `${summary.fleet?.total ?? 0} total sample vehicles` },
        { label: 'On-time services', value: `${summary.trips?.onTimePercent ?? 0}%`, icon: 'clock', tone: 'teal', change: `${summary.trips?.measured ?? 0} measured trips` },
        { label: 'Active routes', value: summary.routes?.active?.toLocaleString() ?? '0', icon: 'route', tone: 'blue', change: 'Computed from demo records' },
        { label: 'Open alerts', value: String(summary.incidents?.open ?? 0).padStart(2, '0'), icon: 'alert', tone: 'amber', change: `${sosAlerts.filter((s) => s.status === 'active').length} active SOS` },
      ]
    : fallbackStats;

  const title = portal.id === 'crew'
    ? 'Good morning, crew'
    : portal.id === 'administration'
      ? 'Operations overview'
      : 'Network intelligence';
  const subtitle = portal.id === 'crew'
    ? 'Your service information and shift tools in one place.'
    : portal.id === 'administration'
      ? 'Control centre for APSRTC demonstration fleet, Paderu corridors, crew duties, bookings, and safety alerts.'
      : 'Explore service patterns with illustrative network insights.';
  const actionLabel = portal.id === 'crew'
    ? 'View shift'
    : portal.id === 'administration'
      ? 'Open reports'
      : 'Analyze delays';
  const serviceRows = fleet.filter((bus) => ['active', 'delayed'].includes(bus.status)).slice(0, 6);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            {portal.label.toUpperCase()} PORTAL
          </div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="heading-actions">
          <div className="date-chip">
            <span className="live-pulse" /> Demo snapshot · {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
          <Link className="button button-primary" to={overviewTarget[portal.id]}>
            <Sparkles size={16} />
            {actionLabel}
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>

      {portal.id === 'administration' && (
        <AdminAuthGate auth={adminAuth} onSignedIn={() => void loadSummary()} title="Sign in as Admin to unlock full analytics & SOS alerts" />
      )}

      {portal.id === 'administration' && (
        <SosBanner alerts={sosAlerts} onAction={() => navigate('/admin/incidents')} />
      )}

      {bannerVisible && (
        <div className="demo-banner">
          <div className="demo-banner-icon"><Sparkles size={17} /></div>
          <div>
            <strong>Demonstration data · API {apiState}</strong>
            <span>All figures, reservations, and vehicle locations are simulated or public reference data — not live APSRTC OPRS feeds.</span>
          </div>
          <button type="button" aria-label="Dismiss notice" onClick={() => setBannerVisible(false)}>×</button>
        </div>
      )}

      <div className="stats-grid">
        {stats.map((stat, index) => {
          const Icon = iconMap[stat.icon];
          return (
            <article className="stat-card" key={stat.label}>
              <div className="stat-top">
                <span>{stat.label}</span>
                <span className={`stat-icon ${stat.tone}`}><Icon size={17} /></span>
              </div>
              <div className="stat-value">{stat.value}</div>
              <div className="stat-foot">
                <span className={`trend ${index === 3 ? 'down' : ''}`}>
                  {index === 3 ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}
                  {summary ? 'DEMO' : 'SAMPLE'}
                </span>
                <span>{stat.change}</span>
              </div>
            </article>
          );
        })}
      </div>

      <div className="dashboard-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Service reliability</h2>
              <p>{historyData.length ? 'Backend demonstration history' : 'Illustrative on-time service trend'}</p>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <select
                aria-label="History window"
                className="select-chip"
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
              >
                <option value={7}>Last 7 days</option>
                <option value={14}>Last 14 days</option>
                <option value={30}>Last 30 days</option>
              </select>
            </label>
          </div>
          <div className="chart-legend">
            <span><i className="legend-teal" /> On time %</span>
            <span><i className="legend-soft" /> Delayed %</span>
          </div>
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <defs>
                  <linearGradient id="onTimeFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0d9a87" stopOpacity={0.17} />
                    <stop offset="100%" stopColor="#0d9a87" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#edf1f3" vertical={false} />
                <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} dy={9} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} tickFormatter={(value) => `${value}%`} />
                <Tooltip contentStyle={{ border: '1px solid #e7ecef', borderRadius: 12, fontSize: 12, boxShadow: '0 8px 24px #14314212' }} />
                <Area type="monotone" dataKey="onTime" name="On time %" stroke="#0d9a87" strokeWidth={2.5} fill="url(#onTimeFill)" />
                <Area type="monotone" dataKey="delayed" name="Delayed %" stroke="#f1aa4a" strokeWidth={2} fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel map-panel">
          <div className="panel-heading" style={{ marginBottom: 10 }}>
            <div>
              <h2>Fleet activity</h2>
              <p>Simulated locations · Andhra Pradesh &amp; Paderu</p>
            </div>
            <Link className="panel-link" to={fleetTarget[portal.id]}>
              View fleet <ArrowRight size={14} />
            </Link>
          </div>
          <MapShell
            buses={fleet}
            stops={stops}
            height="205px"
            zoom={6}
            scrollWheelZoom={false}
            zoomControl={false}
            tag="SIMULATED GPS"
            showLegend
            onSelectBus={() => navigate(fleetTarget[portal.id])}
          />
        </section>
      </div>

      <section className="panel route-panel">
        <div className="panel-heading">
          <div>
            <h2>Current service activity</h2>
            <p>Active and delayed sample vehicles</p>
          </div>
          <Link className="panel-link" to={serviceTarget[portal.id]}>
            View services <ArrowRight size={14} />
          </Link>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>SERVICE</th>
                <th>CODE</th>
                <th>BUS</th>
                <th>STATUS</th>
                <th>SPEED</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {serviceRows.map((bus) => (
                <tr key={bus._id}>
                  <td>
                    <div className="service-name">
                      <span className="service-icon"><BusFront size={15} /></span>
                      <strong>{bus.routeName}</strong>
                    </div>
                  </td>
                  <td className="table-code">{bus.routeId || '—'}</td>
                  <td className="bus-code">{bus.busNumber}</td>
                  <td>
                    <span className={`status-pill ${bus.status === 'delayed' ? 'delayed' : 'on-time'}`}>
                      <i />
                      {bus.status}
                    </span>
                  </td>
                  <td className="time-cell">{bus.speedKph ?? 0} km/h</td>
                  <td>
                    <Link className="row-arrow" to={fleetTarget[portal.id]} aria-label={`View ${bus.busNumber}`}>
                      <ArrowRight size={15} />
                    </Link>
                  </td>
                </tr>
              ))}
              {!serviceRows.length && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 18 }}>
                    No active or delayed demonstration vehicles loaded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-footnote">
          {apiState === 'connected'
            ? 'Vehicle status and speed update from the local GPS simulator.'
            : 'Start the local backend to view current simulated fleet activity.'}
        </div>
      </section>
    </>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAnalytics, fetchResource } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminStatusPill,
  DemoNoticeBanner,
  useAdminAuth,
} from './adminShared.jsx';

const PIE_COLORS = ['#0d9584', '#e6a03a', '#4f77bc', '#a85549'];

export default function AdminReports() {
  const auth = useAdminAuth();
  const [depots, setDepots] = useState([]);
  const [depotId, setDepotId] = useState('');
  const [days, setDays] = useState(7);
  const [overview, setOverview] = useState(null);
  const [delays, setDelays] = useState([]);
  const [routePerf, setRoutePerf] = useState([]);
  const [history, setHistory] = useState([]);
  const [anomalies, setAnomalies] = useState([]);
  const [revenue, setRevenue] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const depotsRes = await fetchResource('depots', {}, auth.token).catch(() => null);
      if (depotsRes?.data) setDepots(depotsRes.data);

      const params = { ...(depotId ? { depotId } : {}), days };
      const overviewRes = await fetchAnalytics('overview', params, auth.token).catch(() => null);
      if (overviewRes?.data) setOverview(overviewRes.data);

      if (!auth.token) {
        setDelays([]);
        setRoutePerf([]);
        setHistory([]);
        setAnomalies([]);
        setRevenue(null);
        return;
      }

      const [delaysRes, routesRes, historyRes, anomaliesRes, revenueRes] = await Promise.allSettled([
        fetchAnalytics('delays', params, auth.token),
        fetchAnalytics('routes', params, auth.token),
        fetchAnalytics('history', params, auth.token),
        fetchAnalytics('anomalies', params, auth.token),
        fetchAnalytics('revenue', params, auth.token),
      ]);

      if (delaysRes.status === 'fulfilled') setDelays(delaysRes.value?.data ?? []);
      if (routesRes.status === 'fulfilled') setRoutePerf(routesRes.value?.data ?? []);
      if (historyRes.status === 'fulfilled') setHistory(historyRes.value?.data ?? []);
      if (anomaliesRes.status === 'fulfilled') setAnomalies(anomaliesRes.value?.data ?? []);
      if (revenueRes.status === 'fulfilled') setRevenue(revenueRes.value?.data ?? null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token, depotId, days]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const fleetBreakdown = useMemo(() => {
    if (!overview?.fleet) return [];
    const { active = 0, delayed = 0, maintenance = 0, offline = 0 } = overview.fleet;
    const onSchedule = Math.max(0, active - delayed);
    return [
      { name: 'Active on-schedule', value: onSchedule },
      { name: 'Delayed', value: delayed },
      { name: 'Maintenance', value: maintenance },
      { name: 'Offline', value: offline },
    ].filter((item) => item.value > 0);
  }, [overview]);

  const topDelayChart = useMemo(
    () =>
      [...delays]
        .sort((a, b) => (b.averageDelayMinutes ?? 0) - (a.averageDelayMinutes ?? 0) || (b.delayedTrips ?? 0) - (a.delayedTrips ?? 0))
        .slice(0, 10),
    [delays],
  );

  function downloadCsv() {
    const header = ['Route Code', 'Route Name', 'Distance (km)', 'Ghat', 'Active Buses', 'Trips', 'Avg Delay (min)', 'Avg Occupancy %'];
    const rows = routePerf.map((r) => [
      r.routeCode,
      `"${String(r.routeName ?? '').replaceAll('"', '""')}"`,
      r.distanceKm ?? 0,
      r.isGhat ? 'Yes' : 'No',
      r.activeBuses ?? 0,
      r.trips ?? 0,
      r.averageDelayMinutes ?? 0,
      r.averageOccupancyPercent ?? 0,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apsrtc-demo-report-${days}d.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Operations Reports &amp; Analytics</h1>
          <p>Depot-scoped operational KPIs, Recharts performance trends, route delays, and demo booking revenue.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadReports()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={downloadCsv} disabled={!routePerf.length}>
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} text="All analytics, revenue figures, and delay indicators are computed from demonstration records and simulated telemetry." />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} title="Sign in as Admin to load detailed delay, route, and revenue analytics" />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Depot scope
            <select value={depotId} onChange={(e) => setDepotId(e.target.value)}>
              <option value="">All depots (statewide)</option>
              {depots.map((d) => (
                <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Reporting window
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </label>
        </div>
      </section>

      <div className="stats-grid">
        <article className="stat-card">
          <div className="stat-top"><span>Active fleet</span></div>
          <div className="stat-value">{overview?.fleet?.active ?? '—'}</div>
          <div className="stat-foot"><span>Of {overview?.fleet?.total ?? 0} buses</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>On-time rate</span></div>
          <div className="stat-value">{overview?.trips ? `${overview.trips.onTimePercent}%` : '—'}</div>
          <div className="stat-foot"><span>{overview?.trips?.measured ?? 0} measured trips</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Active routes</span></div>
          <div className="stat-value">{overview?.routes?.active ?? '—'}</div>
          <div className="stat-foot"><span>{overview?.routes?.ghatRoutes ?? 0} ghat corridors</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Demo booking revenue</span></div>
          <div className="stat-value">₹{(revenue?.totalDemoRevenueInr ?? overview?.bookings?.demoRevenueInr ?? 0).toLocaleString()}</div>
          <div className="stat-foot"><span>{revenue?.confirmedBookings ?? overview?.bookings?.confirmed ?? 0} confirmed demo bookings</span></div>
        </article>
      </div>

      <div className="dashboard-grid" style={{ marginBottom: 14 }}>
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Weekly On-Time &amp; Trip Volume</h2>
              <p>From /api/analytics/history (demonstration series)</p>
            </div>
          </div>
          <div style={{ height: 240, marginTop: 12 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="reportOnTime" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0d9a87" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#0d9a87" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#edf1f3" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Legend />
                <Area type="monotone" dataKey="onTimePercent" name="On-time %" stroke="#0d9a87" strokeWidth={2.5} fill="url(#reportOnTime)" />
                <Area type="monotone" dataKey="completedTrips" name="Completed trips" stroke="#4f77bc" strokeWidth={2} fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Fleet Status Breakdown</h2>
              <p>Active, delayed, maintenance, and offline vehicles</p>
            </div>
          </div>
          <div style={{ height: 240, marginTop: 12 }}>
            {fleetBreakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={fleetBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={82} paddingAngle={3}>
                    {fleetBreakdown.map((entry, index) => (
                      <Cell key={entry.name} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="empty-state">No fleet status data available yet.</div>
            )}
          </div>
        </section>
      </div>

      <div className="dashboard-grid" style={{ marginBottom: 14 }}>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Route Delay Analysis (Top 10)</h2>
              <p>Average delay minutes &amp; delayed trips from /api/analytics/delays</p>
            </div>
          </div>
          <div style={{ height: 250, marginTop: 12 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topDelayChart} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#edf1f3" vertical={false} />
                <XAxis dataKey="routeCode" tick={{ fontSize: 10, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="averageDelayMinutes" name="Avg delay (min)" fill="#e6a03a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="delayedTrips" name="Delayed trips" fill="#0d9584" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Demo Booking Revenue by Route</h2>
              <p>From /api/analytics/revenue (demo reservations only)</p>
            </div>
          </div>
          <div style={{ height: 250, marginTop: 12 }}>
            {revenue?.byRoute?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenue.byRoute.slice(0, 8)} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#edf1f3" vertical={false} />
                  <XAxis dataKey="routeCode" tick={{ fontSize: 10, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#7f8f96' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="revenueInr" name="Demo revenue (₹)" fill="#4f77bc" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="empty-state">No demo booking revenue recorded for the current filter.</div>
            )}
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginBottom: 14 }}>
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Route Performance Matrix ({routePerf.length})</h2>
            <p>Distance, ghat classification, active buses, occupancy, and average delay</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Route</th>
                <th>Distance</th>
                <th>Active Buses</th>
                <th>Avg Occupancy</th>
                <th>Trips (Measured)</th>
                <th>Avg Delay</th>
              </tr>
            </thead>
            <tbody>
              {routePerf.map((row) => (
                <tr key={row.routeCode}>
                  <td>
                    <div className="service-name">
                      <span className="service-icon"><BarChart3 size={14} /></span>
                      <div>
                        <strong>{row.routeCode} · {row.routeName}</strong>
                        {row.isGhat && <div style={{ fontSize: 8, color: '#b86c25' }}>Ghat corridor</div>}
                      </div>
                    </div>
                  </td>
                  <td>{row.distanceKm ?? 0} km</td>
                  <td>{row.activeBuses ?? 0}</td>
                  <td>{row.averageOccupancyPercent ?? 0}%</td>
                  <td>{row.trips ?? 0} ({row.measuredTrips ?? 0})</td>
                  <td>{row.averageDelayMinutes ?? 0} min</td>
                </tr>
              ))}
              {!routePerf.length && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 20 }}>
                    {auth.token ? 'No route performance records available.' : 'Sign in as Admin above to load route analytics.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Detected Operational Anomalies ({anomalies.length})</h2>
            <p>Low-speed thresholds &amp; open reported incidents</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Severity</th>
                <th>Route / Bus</th>
                <th>Description</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((item) => (
                <tr key={item.id}>
                  <td><strong>{item.type}</strong></td>
                  <td><AdminStatusPill status={item.severity} /></td>
                  <td>{item.routeCode || '—'} {item.busNumber ? `· ${item.busNumber}` : ''}</td>
                  <td style={{ maxWidth: 320, whiteSpace: 'normal' }}>{item.description}</td>
                  <td><span className="source-label">{item.source}</span></td>
                </tr>
              ))}
              {!anomalies.length && (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 20 }}>
                    No active anomalies detected.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

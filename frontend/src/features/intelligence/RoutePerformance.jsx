import { useCallback, useEffect, useState } from 'react';
import { BusFront, Route } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAiInsights, fetchAnalytics } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  AiNarrativePanel,
  CHART_TOOLTIP_STYLE,
  IntelligenceAuthPrompt,
  IntelligenceDemoNotice,
  IntelligenceHeader,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

export default function RoutePerformance() {
  const { token, signInDemo } = useIntelligenceToken();
  const [routes, setRoutes] = useState([]);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [perfRes, insightRes] = await Promise.all([
        fetchAnalytics('routes', {}, token),
        fetchAiInsights(token),
      ]);
      setRoutes(perfRes?.data ?? []);
      setInsights(insightRes?.data ?? null);
    } catch (err) {
      setError(err.message || 'Unable to load route performance.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = getDemoSocket('intelligence');
    const refresh = () => { void loadData(); };
    socket.on('demo:data-updated', refresh);
    socket.connect();
    return () => {
      socket.off('demo:data-updated', refresh);
      socket.disconnect();
    };
  }, [loadData, token]);

  const totalDistance = routes.reduce((sum, r) => sum + (r.distanceKm ?? 0), 0);
  const activeBusTotal = routes.reduce((sum, r) => sum + (r.activeBuses ?? 0), 0);

  return (
    <div>
      <IntelligenceHeader
        title="Route Performance"
        subtitle="Corridor utilization, active bus coverage, distance profiles, and delay comparisons."
        onRefresh={() => void loadData()}
        loading={loading}
      />
      <IntelligenceDemoNotice />

      {!token && <IntelligenceAuthPrompt onSignIn={signInDemo} error={error} />}
      {token && error && (
        <div className="inline-alert error">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      {token && (
        <>
          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-top"><span>Total Routes</span><span className="stat-icon blue"><Route size={16} /></span></div>
              <div className="stat-value">{routes.length}</div>
              <div className="stat-foot"><span className="trend">NETWORK</span><span>State &amp; Paderu corridors</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Combined Route Km</span><span className="stat-icon teal"><Route size={16} /></span></div>
              <div className="stat-value">{totalDistance.toLocaleString()} km</div>
              <div className="stat-foot"><span className="trend">COVERAGE</span><span>Demo corridor length</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Assigned Active Buses</span><span className="stat-icon green"><BusFront size={16} /></span></div>
              <div className="stat-value">{activeBusTotal}</div>
              <div className="stat-foot"><span className="trend">FLEET</span><span>Operating on routes</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Measured Trips</span><span className="stat-icon amber"><Route size={16} /></span></div>
              <div className="stat-value">{routes.reduce((s, r) => s + (r.measuredTrips ?? 0), 0)}</div>
              <div className="stat-foot"><span className="trend">DEMO</span><span>In-progress / completed</span></div>
            </article>
          </div>

          <section className="panel chart-panel" style={{ marginBottom: 15 }}>
            <div className="panel-heading">
              <div>
                <h2>Corridor Distance vs Average Delay</h2>
                <p>Comparing route length (km) against average delay (min)</p>
              </div>
            </div>
            <div className="chart-wrap" style={{ height: 250 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={routes} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#edf1f3" vertical={false} />
                  <XAxis dataKey="routeCode" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 10 }} />
                  <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                  <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="left" dataKey="distanceKm" name="Distance (km)" fill="#0d9a87" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="averageDelayMinutes" name="Avg Delay (min)" stroke="#e69f3a" strokeWidth={2.5} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {insights?.narratives && (
            <AiNarrativePanel title="AI Corridor Insights" narratives={insights.narratives} generatedAt={insights.generatedAt} />
          )}

          <section className="panel route-panel">
            <div className="panel-heading">
              <div>
                <h2>Route Performance Matrix</h2>
                <p>Active buses, trip counts, and delay averages per route</p>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>CODE</th>
                    <th>ROUTE NAME</th>
                    <th>DISTANCE</th>
                    <th>ACTIVE BUSES</th>
                    <th>TRIPS</th>
                    <th>MEASURED</th>
                    <th>AVG DELAY</th>
                  </tr>
                </thead>
                <tbody>
                  {routes.map((row) => (
                    <tr key={row.routeCode}>
                      <td className="table-code">{row.routeCode}</td>
                      <td><strong style={{ color: '#27434e' }}>{row.routeName}</strong></td>
                      <td>{row.distanceKm} km</td>
                      <td>{row.activeBuses}</td>
                      <td>{row.trips}</td>
                      <td>{row.measuredTrips}</td>
                      <td>{row.averageDelayMinutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

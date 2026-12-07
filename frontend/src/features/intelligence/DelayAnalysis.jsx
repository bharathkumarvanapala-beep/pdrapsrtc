import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Clock3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAiInsights, fetchAnalytics } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  CHART_TOOLTIP_STYLE,
  IntelligenceAuthPrompt,
  IntelligenceDemoNotice,
  IntelligenceHeader,
  SeverityPill,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

export default function DelayAnalysis() {
  const { token, signInDemo } = useIntelligenceToken();
  const [delays, setDelays] = useState([]);
  const [hotspots, setHotspots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [delayRes, insightRes] = await Promise.all([
        fetchAnalytics('delays', {}, token),
        fetchAiInsights(token),
      ]);
      setDelays(delayRes?.data ?? []);
      setHotspots(insightRes?.data?.delayHotspots ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load delay analysis.');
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

  const totalDelayedTrips = delays.reduce((sum, r) => sum + (r.delayedTrips ?? 0), 0);
  const maxAvgDelay = delays.reduce((max, r) => Math.max(max, r.averageDelayMinutes ?? 0), 0);

  return (
    <div>
      <IntelligenceHeader
        title="Delay Analysis"
        subtitle="Route-level delay patterns, delayed trip counts, and AI-generated root-cause narratives."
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
              <div className="stat-top"><span>Routes Analyzed</span><span className="stat-icon blue"><BarChart3 size={16} /></span></div>
              <div className="stat-value">{delays.length}</div>
              <div className="stat-foot"><span className="trend">NETWORK</span><span>Including Paderu corridors</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Delayed Trips (&gt;5 min)</span><span className="stat-icon amber"><Clock3 size={16} /></span></div>
              <div className="stat-value">{totalDelayedTrips}</div>
              <div className="stat-foot"><span className="trend down">DELAY</span><span>Demo trip feed</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Peak Average Delay</span><span className="stat-icon amber"><Clock3 size={16} /></span></div>
              <div className="stat-value">+{maxAvgDelay} min</div>
              <div className="stat-foot"><span className="trend down">MAX</span><span>Worst corridor average</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>High-Severity Hotspots</span><span className="stat-icon teal"><BarChart3 size={16} /></span></div>
              <div className="stat-value">{hotspots.filter((h) => h.severity === 'high').length}</div>
              <div className="stat-foot"><span className="trend">AI FLAGGED</span><span>Needs schedule buffer</span></div>
            </article>
          </div>

          <section className="panel chart-panel" style={{ marginBottom: 15 }}>
            <div className="panel-heading">
              <div>
                <h2>Average Delay Minutes &amp; Delayed Trips by Route</h2>
                <p>Comparison across active demonstration routes</p>
              </div>
            </div>
            <div className="chart-wrap" style={{ height: 245 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={delays} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#edf1f3" vertical={false} />
                  <XAxis dataKey="routeCode" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 10 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="averageDelayMinutes" name="Avg Delay (min)" fill="#e69f3a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="delayedTrips" name="Delayed Trips" fill="#4f77bc" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="panel route-panel">
            <div className="panel-heading">
              <div>
                <h2>AI Delay Hotspot Explanations</h2>
                <p>Generated from trip delays, ghat road flags, and open incident records</p>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>CODE</th>
                    <th>ROUTE</th>
                    <th>TRIPS</th>
                    <th>DELAYED</th>
                    <th>AVG DELAY</th>
                    <th>SEVERITY</th>
                    <th>AI EXPLANATION</th>
                  </tr>
                </thead>
                <tbody>
                  {hotspots.map((row) => (
                    <tr key={row.routeCode}>
                      <td className="table-code">{row.routeCode}</td>
                      <td><strong style={{ color: '#27434e' }}>{row.routeName}</strong></td>
                      <td>{row.trips}</td>
                      <td>{row.delayedTrips}</td>
                      <td>{row.averageDelayMinutes} min</td>
                      <td><SeverityPill severity={row.severity} /></td>
                      <td style={{ whiteSpace: 'normal', minWidth: 280 }}>{row.explanation}</td>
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

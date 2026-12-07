import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, BarChart3, BusFront, Clock3, Route, ShieldAlert } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
  SeverityPill,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

const intelligenceLinks = [
  { label: 'ETA Analytics', detail: 'Stop & fleet ETA accuracy', to: '/intelligence/eta-analytics', icon: Activity },
  { label: 'Delay Analysis', detail: 'Hotspots & AI explanations', to: '/intelligence/delay-analysis', icon: BarChart3 },
  { label: 'Route Performance', detail: 'Corridors & ghat operations', to: '/intelligence/route-performance', icon: Route },
  { label: 'Historical Data', detail: '7-day reliability trend', to: '/intelligence/historical-data', icon: Clock3 },
  { label: 'Anomaly Detection', detail: 'Speed & incident alerts', to: '/intelligence/anomaly-detection', icon: ShieldAlert },
];

export default function IntelligenceOverview() {
  const { token, signInDemo } = useIntelligenceToken();
  const [insights, setInsights] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [insightsRes, historyRes] = await Promise.all([
        fetchAiInsights(token),
        fetchAnalytics('history', {}, token),
      ]);
      setInsights(insightsRes?.data ?? null);
      setHistory(historyRes?.data ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load Smart Intelligence overview.');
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

  const summary = insights?.summary;
  const hotspots = (insights?.delayHotspots ?? []).slice(0, 6);
  const anomalies = (insights?.anomalyExplanations ?? []).slice(0, 4);

  return (
    <div>
      <IntelligenceHeader
        title="Smart Intelligence Overview"
        subtitle="AI-assisted operational narratives, delay hotspots, and fleet telemetry charts."
        onRefresh={() => void loadData()}
        loading={loading}
        backTo={null}
      />
      <IntelligenceDemoNotice notice={insights?.dataNotice} />

      {!token && <IntelligenceAuthPrompt onSignIn={signInDemo} error={error} />}
      {token && error && (
        <div className="inline-alert error">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      {token && summary && (
        <>
          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-top"><span>Active Demo Fleet</span><span className="stat-icon green"><BusFront size={16} /></span></div>
              <div className="stat-value">{summary.fleet?.active ?? 0} / {summary.fleet?.total ?? 0}</div>
              <div className="stat-foot"><span className="trend">AVG {summary.avgSpeedKph ?? 0} km/h</span><span>{summary.fleet?.delayed ?? 0} delayed</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>On-Time Adherence</span><span className="stat-icon teal"><Clock3 size={16} /></span></div>
              <div className="stat-value">{summary.trips?.onTimePercent ?? 0}%</div>
              <div className="stat-foot"><span className="trend">DEMO</span><span>{summary.trips?.measured ?? 0} measured trips</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Active Corridors</span><span className="stat-icon blue"><Route size={16} /></span></div>
              <div className="stat-value">{summary.routes?.active ?? 0}</div>
              <div className="stat-foot"><span className="trend">{summary.ghatRoutes ?? 0} GHAT</span><span>Including Paderu network</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Open Anomalies &amp; SOS</span><span className="stat-icon amber"><ShieldAlert size={16} /></span></div>
              <div className="stat-value">{anomalies.length}</div>
              <div className="stat-foot"><span className="trend down">REVIEW</span><span>{summary.openSosAlerts ?? 0} active SOS</span></div>
            </article>
          </div>

          <AiNarrativePanel
            title="AI Executive Network Summary"
            narratives={insights?.narratives ?? []}
            generatedAt={insights?.generatedAt}
          />

          <div className="dashboard-grid">
            <section className="panel chart-panel">
              <div className="panel-heading">
                <div>
                  <h2>Weekly On-Time Trend</h2>
                  <p>Illustrative 7-day service adherence (%)</p>
                </div>
                <Link className="panel-link" to="/intelligence/historical-data">History <ArrowRight size={13} /></Link>
              </div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={history} margin={{ top: 10, right: 8, left: -22, bottom: 0 }}>
                    <defs>
                      <linearGradient id="intelOnTime" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0d9a87" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#0d9a87" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#edf1f3" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                    <YAxis domain={[70, 100]} axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="onTimePercent" name="On-time %" stroke="#0d9a87" strokeWidth={2.5} fill="url(#intelOnTime)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="panel chart-panel">
              <div className="panel-heading">
                <div>
                  <h2>Delay Hotspots by Route</h2>
                  <p>Average delay minutes on active routes</p>
                </div>
                <Link className="panel-link" to="/intelligence/delay-analysis">Analyze delays <ArrowRight size={13} /></Link>
              </div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hotspots} margin={{ top: 10, right: 8, left: -22, bottom: 0 }}>
                    <CartesianGrid stroke="#edf1f3" vertical={false} />
                    <XAxis dataKey="routeCode" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 10 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Bar dataKey="averageDelayMinutes" name="Avg Delay (min)" fill="#e69f3a" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="panel route-panel" style={{ marginBottom: 15 }}>
            <div className="panel-heading">
              <div>
                <h2>AI Delay Hotspot Explanations</h2>
                <p>Contextual reasoning across ghat and plains corridors</p>
              </div>
              <Link className="panel-link" to="/intelligence/anomaly-detection">View anomalies <ArrowRight size={13} /></Link>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>ROUTE</th>
                    <th>TERRAIN</th>
                    <th>AVG DELAY</th>
                    <th>SEVERITY</th>
                    <th>AI EXPLANATION</th>
                  </tr>
                </thead>
                <tbody>
                  {hotspots.map((item) => (
                    <tr key={item.routeCode}>
                      <td><strong style={{ color: '#27434e' }}>{item.routeCode}</strong> · {item.routeName}</td>
                      <td>{item.isGhat ? 'Ghat Road' : 'Plains'}</td>
                      <td>{item.averageDelayMinutes} min</td>
                      <td><SeverityPill severity={item.severity} /></td>
                      <td style={{ whiteSpace: 'normal', minWidth: 260 }}>{item.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <section className="passenger-quick-actions">
        <div className="passenger-section-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" />ANALYTICS MODULES</div>
            <h2>Explore Smart Intelligence views</h2>
          </div>
        </div>
        <div className="passenger-action-grid">
          {intelligenceLinks.map(({ label, detail, to, icon: Icon }) => (
            <Link className="passenger-action-card" to={to} key={to}>
              <span><Icon size={17} /></span>
              <strong>{label}</strong>
              <small>{detail}</small>
              <ArrowRight size={15} className="action-arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

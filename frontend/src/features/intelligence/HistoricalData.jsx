import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, TrendingUp } from 'lucide-react';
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
import { fetchAnalytics } from '../../lib/api.js';
import {
  CHART_TOOLTIP_STYLE,
  IntelligenceAuthPrompt,
  IntelligenceDemoNotice,
  IntelligenceHeader,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

export default function HistoricalData() {
  const { token, signInDemo } = useIntelligenceToken();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchAnalytics('history', {}, token);
      setHistory(res?.data ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load historical data.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totalTrips = history.reduce((sum, item) => sum + (item.completedTrips ?? 0), 0);
  const avgOnTime = history.length
    ? Math.round(history.reduce((sum, item) => sum + (item.onTimePercent ?? 0), 0) / history.length * 10) / 10
    : 0;
  const bestDay = history.reduce((best, item) => (!best || item.onTimePercent > best.onTimePercent ? item : best), null);

  return (
    <div>
      <IntelligenceHeader
        title="Historical Data"
        subtitle="7-day illustrative trend of completed trips and schedule adherence."
        onRefresh={() => void loadData()}
        loading={loading}
      />
      <IntelligenceDemoNotice notice="Historical weekly metrics come from the backend illustrative-demo series (/api/analytics/history)." />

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
              <div className="stat-top"><span>7-Day Completed Trips</span><span className="stat-icon teal"><CalendarDays size={16} /></span></div>
              <div className="stat-value">{totalTrips.toLocaleString()}</div>
              <div className="stat-foot"><span className="trend">ILLUSTRATIVE</span><span>Sample weekly volume</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Weekly Avg On-Time</span><span className="stat-icon green"><CheckCircle2 size={16} /></span></div>
              <div className="stat-value">{avgOnTime}%</div>
              <div className="stat-foot"><span className="trend">TREND</span><span>5-min tolerance</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Best Performing Day</span><span className="stat-icon blue"><TrendingUp size={16} /></span></div>
              <div className="stat-value">{bestDay ? `${bestDay.day} (${bestDay.onTimePercent}%)` : '—'}</div>
              <div className="stat-foot"><span className="trend">PEAK</span><span>Highest adherence</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Days Tracked</span><span className="stat-icon amber"><CalendarDays size={16} /></span></div>
              <div className="stat-value">{history.length}</div>
              <div className="stat-foot"><span className="trend">DEMO</span><span>Mon – Sun window</span></div>
            </article>
          </div>

          <div className="dashboard-grid">
            <section className="panel chart-panel">
              <div className="panel-heading">
                <div>
                  <h2>Daily On-Time Percentage</h2>
                  <p>Illustrative adherence trend (%)</p>
                </div>
              </div>
              <div className="chart-wrap" style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={history} margin={{ top: 10, right: 8, left: -22, bottom: 0 }}>
                    <defs>
                      <linearGradient id="histOnTime" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0d9a87" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#0d9a87" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#edf1f3" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                    <YAxis domain={[80, 100]} axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="onTimePercent" name="On-time %" stroke="#0d9a87" strokeWidth={2.5} fill="url(#histOnTime)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="panel chart-panel">
              <div className="panel-heading">
                <div>
                  <h2>Daily Completed Trips</h2>
                  <p>Illustrative daily trip volume</p>
                </div>
              </div>
              <div className="chart-wrap" style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={history} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#edf1f3" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Bar dataKey="completedTrips" name="Completed Trips" fill="#4f77bc" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

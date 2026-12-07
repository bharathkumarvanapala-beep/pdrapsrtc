import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, Sparkles } from 'lucide-react';
import {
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
  CHART_TOOLTIP_STYLE,
  IntelligenceAuthPrompt,
  IntelligenceDemoNotice,
  IntelligenceHeader,
  SeverityPill,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

export default function AnomalyDetection() {
  const { token, signInDemo } = useIntelligenceToken();
  const [anomalies, setAnomalies] = useState([]);
  const [explained, setExplained] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [anomRes, insightRes] = await Promise.all([
        fetchAnalytics('anomalies', {}, token),
        fetchAiInsights(token),
      ]);
      setAnomalies(anomRes?.data ?? []);
      setExplained(insightRes?.data?.anomalyExplanations ?? []);
    } catch (err) {
      setError(err.message || 'Unable to load anomaly detection.');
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
    socket.on('sos:alert', refresh);
    socket.connect();
    return () => {
      socket.off('demo:data-updated', refresh);
      socket.off('sos:alert', refresh);
      socket.disconnect();
    };
  }, [loadData, token]);

  const rows = explained.length ? explained : anomalies;
  const chartData = [
    {
      category: 'Low Speed',
      count: rows.filter((r) => r.type === 'low-speed').length,
    },
    {
      category: 'Incidents',
      count: rows.filter((r) => r.type === 'reported-incident').length,
    },
    {
      category: 'SOS Alerts',
      count: rows.filter((r) => r.type === 'sos-alert').length,
    },
  ];

  return (
    <div>
      <IntelligenceHeader
        title="Anomaly Detection"
        subtitle="Rule-based speed anomalies, open incidents, active SOS alerts, and AI action recommendations."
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
              <div className="stat-top"><span>Total Flagged Items</span><span className="stat-icon amber"><ShieldAlert size={16} /></span></div>
              <div className="stat-value">{rows.length}</div>
              <div className="stat-foot"><span className="trend down">ACTIVE</span><span>Speed + incidents + SOS</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>High Severity</span><span className="stat-icon amber"><AlertTriangle size={16} /></span></div>
              <div className="stat-value">{rows.filter((r) => r.severity === 'high').length}</div>
              <div className="stat-foot"><span className="trend down">PRIORITY</span><span>Immediate attention</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Low-Speed Vehicles</span><span className="stat-icon blue"><ShieldAlert size={16} /></span></div>
              <div className="stat-value">{rows.filter((r) => r.type === 'low-speed').length}</div>
              <div className="stat-foot"><span className="trend">THRESHOLD</span><span>Below 20 km/h demo</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Open Incidents &amp; SOS</span><span className="stat-icon teal"><ShieldAlert size={16} /></span></div>
              <div className="stat-value">{rows.filter((r) => r.type !== 'low-speed').length}</div>
              <div className="stat-foot"><span className="trend">OPS FEED</span><span>Crew &amp; passenger reports</span></div>
            </article>
          </div>

          <section className="panel chart-panel" style={{ marginBottom: 15 }}>
            <div className="panel-heading">
              <div>
                <h2>Detected Anomalies by Category</h2>
                <p>Breakdown of rule-based speed drops, operational incidents, and SOS alerts</p>
              </div>
            </div>
            <div className="chart-wrap" style={{ height: 210 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#edf1f3" vertical={false} />
                  <XAxis dataKey="category" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar dataKey="count" name="Active Anomalies" fill="#d7794d" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="panel" style={{ display: 'grid', gap: 10 }}>
            <div className="panel-heading">
              <div>
                <h2>AI Anomaly Explanations &amp; Recommended Actions</h2>
                <p>Context-aware diagnosis combining ghat terrain, vehicle speed, and incident logs</p>
              </div>
            </div>

            {rows.length === 0 ? (
              <div className="empty-state">
                <Sparkles size={18} />
                <strong>No anomalies detected</strong>
                <span>All simulated vehicles and corridors are currently within normal demo parameters.</span>
              </div>
            ) : (
              rows.map((item) => (
                <article
                  key={item.id}
                  style={{
                    border: '1px solid #e8eef0',
                    borderRadius: 9,
                    padding: 13,
                    background: '#fbfcfd',
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 12, color: '#203743' }}>
                        {item.type === 'low-speed' ? `Low Speed · ${item.busNumber || 'Bus'}` : item.type === 'sos-alert' ? 'SOS Emergency Alert' : 'Reported Incident'}
                      </strong>
                      {item.routeCode && <span className="table-code" style={{ fontSize: 10 }}>{item.routeCode}</span>}
                      {item.isGhat && <span className="status-pill monitoring"><i />Ghat Road</span>}
                    </div>
                    <SeverityPill severity={item.severity} />
                  </div>
                  <p style={{ margin: 0, fontSize: 11, color: '#455e68', lineHeight: 1.5 }}>{item.explanation || item.description}</p>
                  {item.recommendedAction && (
                    <div style={{ fontSize: 10, color: '#0d7e70', fontWeight: 600 }}>
                      Recommended action: {item.recommendedAction}
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}

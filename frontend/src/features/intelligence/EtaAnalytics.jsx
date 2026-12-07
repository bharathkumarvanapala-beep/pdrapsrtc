import { useCallback, useEffect, useState } from 'react';
import { Activity, Clock3, Gauge } from 'lucide-react';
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
import { apiRequest, fetchAiInsights, fetchEtaStops, fetchFleet } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  AiNarrativePanel,
  CHART_TOOLTIP_STYLE,
  IntelligenceAuthPrompt,
  IntelligenceDemoNotice,
  IntelligenceHeader,
  useIntelligenceToken,
} from './IntelligenceShared.jsx';

export default function EtaAnalytics() {
  const { token, signInDemo } = useIntelligenceToken();
  const [fleetEta, setFleetEta] = useState([]);
  const [stopEtas, setStopEtas] = useState([]);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [etaRes, fleetRes, stopRes] = await Promise.all([
        apiRequest('/eta'),
        fetchFleet(),
        fetchEtaStops(),
      ]);
      const fleetMap = new Map((fleetRes?.data ?? []).map((b) => [b._id, b]));
      const merged = (etaRes?.data ?? []).map((item) => {
        const bus = fleetMap.get(item.busId);
        return {
          ...item,
          speedKph: bus?.speedKph ?? 0,
          status: bus?.status ?? 'active',
        };
      });
      setFleetEta(merged);
      setStopEtas((stopRes?.data ?? []).slice(0, 15));

      if (token) {
        const aiRes = await fetchAiInsights(token).catch(() => null);
        if (aiRes?.data) setInsights(aiRes.data);
      }
    } catch (err) {
      setError(err.message || 'Unable to load ETA analytics.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const socket = getDemoSocket('intelligence');
    const refresh = () => { void loadData(); };
    socket.on('fleet:positions', refresh);
    socket.on('demo:data-updated', refresh);
    socket.connect();
    return () => {
      socket.off('fleet:positions', refresh);
      socket.off('demo:data-updated', refresh);
      socket.disconnect();
    };
  }, [loadData]);

  const avgEta = fleetEta.length
    ? Math.round(fleetEta.reduce((sum, item) => sum + (item.etaMinutes ?? 0), 0) / fleetEta.length)
    : 0;
  const avgSpeed = fleetEta.length
    ? Math.round(fleetEta.reduce((sum, item) => sum + (item.speedKph ?? 0), 0) / fleetEta.length)
    : 0;

  return (
    <div>
      <IntelligenceHeader
        title="ETA Analytics"
        subtitle="Simulated fleet remaining ETAs, cruising speeds, and stop-by-stop arrival projections."
        onRefresh={() => void loadData()}
        loading={loading}
      />
      <IntelligenceDemoNotice notice="ETA figures combine simulated GPS coordinates with polyline/distance speed estimation and delay buffers." />

      {!token && <IntelligenceAuthPrompt onSignIn={signInDemo} />}
      {error && (
        <div className="inline-alert error">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      <div className="stats-grid">
        <article className="stat-card">
          <div className="stat-top"><span>Tracked Active Vehicles</span><span className="stat-icon teal"><Activity size={16} /></span></div>
          <div className="stat-value">{fleetEta.length}</div>
          <div className="stat-foot"><span className="trend">SIMULATED</span><span>Live ETA feed</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Average Remaining ETA</span><span className="stat-icon blue"><Clock3 size={16} /></span></div>
          <div className="stat-value">~{avgEta} min</div>
          <div className="stat-foot"><span className="trend">DEMO</span><span>Across active corridors</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Average Fleet Speed</span><span className="stat-icon green"><Gauge size={16} /></span></div>
          <div className="stat-value">{avgSpeed} km/h</div>
          <div className="stat-foot"><span className="trend">TELEMETRY</span><span>Includes ghat slowdowns</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Upcoming Stop ETAs</span><span className="stat-icon amber"><Clock3 size={16} /></span></div>
          <div className="stat-value">{stopEtas.length}</div>
          <div className="stat-foot"><span className="trend">NEXT 15</span><span>Sorted by arrival</span></div>
        </article>
      </div>

      <section className="panel chart-panel" style={{ marginBottom: 15 }}>
        <div className="panel-heading">
          <div>
            <h2>Remaining ETA vs Vehicle Speed</h2>
            <p>Simulated bus terminal ETA (min) and current speed (km/h)</p>
          </div>
        </div>
        <div className="chart-wrap" style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={fleetEta} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="#edf1f3" vertical={false} />
              <XAxis dataKey="routeCode" axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 10 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#8a969d', fontSize: 11 }} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="etaMinutes" name="ETA to End (min)" fill="#0d9a87" radius={[4, 4, 0, 0]} />
              <Bar dataKey="speedKph" name="Speed (km/h)" fill="#4f77bc" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {insights?.narratives && (
        <AiNarrativePanel title="AI ETA & Speed Reliability Notes" narratives={insights.narratives} generatedAt={insights.generatedAt} />
      )}

      <section className="panel route-panel">
        <div className="panel-heading">
          <div>
            <h2>Nearest Upcoming Stop Arrivals (Demo)</h2>
            <p>Computed from simulated bus progress along route geometry</p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>BUS</th>
                <th>ROUTE</th>
                <th>STOP</th>
                <th>CITY</th>
                <th>REMAINING</th>
                <th>ETA</th>
                <th>SOURCE</th>
              </tr>
            </thead>
            <tbody>
              {stopEtas.map((row, idx) => {
                const etaLabel = row.stopped || row.etaMinutes == null ? 'Stopped' : `~${row.etaMinutes} min`;
                return (
                  <tr key={`${row.busId}-${row.stopCode}-${idx}`}>
                    <td className="bus-code">{row.busNumber}</td>
                    <td className="table-code">{row.routeCode}</td>
                    <td><strong style={{ color: '#27434e' }}>{row.stopName}</strong></td>
                    <td>{row.city}</td>
                    <td>{row.distanceKm} km</td>
                    <td><strong>{etaLabel}</strong></td>
                    <td><span className="source-label">{row.gpsSource}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

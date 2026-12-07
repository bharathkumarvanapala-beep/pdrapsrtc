import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock3,
  LifeBuoy,
  LocateFixed,
  PhoneCall,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  createIncident,
  createSosAlert,
  crewTripAction,
  fetchResource,
  fetchSosAlerts,
  updateSosAlert,
} from '../../lib/api.js';
import {
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewStatusPill,
  INCIDENT_SEVERITIES,
  INCIDENT_TYPES,
  SOS_PRESETS,
  formatDateTime,
  titleCase,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewSafety({ initialTab = 'delay' }) {
  const auth = useCrewAuth();
  const { context, sosAlerts, loading, error, setError, refresh } = useCrewContext(auth.token);

  const [tab, setTab] = useState(initialTab);
  const [incidents, setIncidents] = useState([]);
  const [sosList, setSosList] = useState([]);

  const [delayTripId, setDelayTripId] = useState('');
  const [delayMinutes, setDelayMinutes] = useState('15');
  const [delayDescription, setDelayDescription] = useState('');

  const [incidentForm, setIncidentForm] = useState({
    type: 'breakdown',
    severity: 'medium',
    routeCode: '',
    description: '',
  });

  const [sosMessage, setSosMessage] = useState('');
  const [sosSeverity, setSosSeverity] = useState('critical');
  const [sosConfirm, setSosConfirm] = useState(false);

  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const crew = context?.crew;
  const bus = context?.bus;
  const trip = context?.trip;
  const depot = context?.depot;
  const trips = context?.trips ?? [];

  useEffect(() => {
    setTab(initialTab || 'delay');
  }, [initialTab]);

  useEffect(() => {
    if (trip?._id && !delayTripId) setDelayTripId(trip._id);
    if ((trip?.routeId || bus?.routeId) && !incidentForm.routeCode) {
      setIncidentForm((prev) => ({ ...prev, routeCode: trip?.routeId || bus?.routeId || '' }));
    }
  }, [bus?.routeId, delayTripId, incidentForm.routeCode, trip?._id, trip?.routeId]);

  const loadSafetyLogs = useCallback(async () => {
    if (!auth.token) {
      setIncidents([]);
      setSosList([]);
      return;
    }
    const [incRes, sosRes] = await Promise.allSettled([
      fetchResource('incidents', {}, auth.token),
      fetchSosAlerts({}, auth.token),
    ]);
    if (incRes.status === 'fulfilled') setIncidents(incRes.value?.data ?? []);
    if (sosRes.status === 'fulfilled') setSosList(sosRes.value?.data ?? []);
  }, [auth.token]);

  useEffect(() => {
    void loadSafetyLogs();
  }, [loadSafetyLogs]);

  useEffect(() => {
    if (sosAlerts?.length) setSosList(sosAlerts);
  }, [sosAlerts]);

  async function handleDelaySubmit(event) {
    event.preventDefault();
    const targetTripId = delayTripId || trip?._id;
    if (!targetTripId) {
      setError('No assigned trip selected to report delay against.');
      return;
    }
    setBusy('delay');
    setError('');
    setNotice('');
    try {
      const res = await crewTripAction(
        targetTripId,
        'report-delay',
        { delayMinutes: Number(delayMinutes), description: delayDescription.trim() },
        auth.token,
      );
      setNotice(res?.notice || 'Delay logged and passenger advisory created.');
      setDelayDescription('');
      await Promise.all([refresh(), loadSafetyLogs()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleIncidentSubmit(event) {
    event.preventDefault();
    setBusy('incident');
    setError('');
    setNotice('');
    try {
      const res = await createIncident(
        {
          type: incidentForm.type,
          severity: incidentForm.severity,
          routeCode: incidentForm.routeCode.trim(),
          busId: bus?._id || '',
          tripId: trip?._id || '',
          ...(Number.isFinite(bus?.location?.lat)
            ? { location: { lat: bus.location.lat, lng: bus.location.lng } }
            : {}),
          description: incidentForm.description.trim(),
        },
        auth.token,
      );
      setNotice(res?.notice || 'Incident logged in local operations feed.');
      setIncidentForm((prev) => ({ ...prev, description: '' }));
      await loadSafetyLogs();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleSosSubmit(event) {
    event.preventDefault();
    if (!sosMessage.trim()) {
      setError('Describe the emergency briefly before sending Crew SOS.');
      return;
    }
    setBusy('sos');
    setError('');
    setNotice('');
    try {
      const res = await createSosAlert(
        {
          tripId: trip?._id || '',
          busId: bus?._id || '',
          routeCode: trip?.routeId || bus?.routeId || '',
          ...(Number.isFinite(bus?.location?.lat)
            ? { location: { lat: bus.location.lat, lng: bus.location.lng } }
            : {}),
          severity: sosSeverity,
          message: sosMessage.trim(),
        },
        auth.token,
      );
      setNotice(res?.notice || 'Crew SOS alert transmitted to Administration Control Centre.');
      setSosMessage('');
      setSosConfirm(false);
      await Promise.all([refresh(), loadSafetyLogs()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleSosStatus(alert, status) {
    setBusy(`sos-${alert._id}`);
    setError('');
    setNotice('');
    try {
      await updateSosAlert(alert._id, { status }, auth.token);
      setNotice(`SOS ${alert.reference} marked ${titleCase(status)}.`);
      await Promise.all([refresh(), loadSafetyLogs()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            CREW PORTAL · SAFETY, DELAYS & INCIDENTS
          </div>
          <h1>Crew Safety, Delays & SOS</h1>
          <p>Log trip delays, mechanical breakdowns or ghat-road incidents, and trigger emergency Crew SOS alerts.</p>
        </div>
        <div className="heading-actions">
          <div className="paderu-phone-chip">
            <PhoneCall size={13} /> Emergency 112 · APSRTC 149
          </div>
        </div>
      </div>

      <CrewAuthGate auth={auth} onSignedIn={() => { void refresh(); void loadSafetyLogs(); }} />

      {error && (
        <div className="inline-alert error">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
        </div>
      )}
      {notice && (
        <div className="inline-alert success">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice">×</button>
        </div>
      )}

      {auth.token && (
        <>
          <CrewIdentityStrip
            auth={auth}
            crew={crew}
            depot={depot}
            onRefresh={() => {
              void refresh();
              void loadSafetyLogs();
            }}
            refreshing={loading}
          />

          <div className="assistance-tabs" style={{ marginTop: 14 }}>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'delay' ? 'active' : ''}`}
              onClick={() => setTab('delay')}
            >
              <Clock3 size={14} /> Report Delay
            </button>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'incident' ? 'active' : ''}`}
              onClick={() => setTab('incident')}
            >
              <Wrench size={14} /> Report Breakdown / Incident
            </button>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'sos' ? 'active' : ''}`}
              onClick={() => setTab('sos')}
            >
              <ShieldAlert size={14} /> Crew SOS ({sosList.filter((s) => s.status === 'active').length} active)
            </button>
          </div>

          {tab === 'delay' && (
            <div className="dashboard-grid">
              <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleDelaySubmit}>
                <div className="panel-heading">
                  <div>
                    <h2>Report Trip Delay</h2>
                    <p>Updates trip status to Delayed and notifies passengers & Administration.</p>
                  </div>
                  <Clock3 size={18} style={{ color: '#c98c2b' }} />
                </div>

                <label className="form-field">
                  Trip
                  <select value={delayTripId} onChange={(event) => setDelayTripId(event.target.value)} required>
                    <option value="">Select assigned trip…</option>
                    {trips.map((item) => (
                      <option key={item._id} value={item._id}>
                        {item.tripCode} · {item.routeId} ({titleCase(item.status)})
                      </option>
                    ))}
                  </select>
                </label>

                <div>
                  <small className="selection-kicker" style={{ marginBottom: 5 }}>QUICK DELAY PRESETS</small>
                  <div className="chip-group">
                    {[10, 15, 30, 45, 60].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={`select-chip-btn ${Number(delayMinutes) === mins ? 'active' : ''}`}
                        onClick={() => setDelayMinutes(String(mins))}
                      >
                        +{mins} min
                      </button>
                    ))}
                  </div>
                </div>

                <label className="form-field">
                  Estimated Delay (minutes)
                  <input
                    type="number"
                    min="1"
                    max="600"
                    required
                    value={delayMinutes}
                    onChange={(event) => setDelayMinutes(event.target.value)}
                  />
                </label>

                <label className="form-field">
                  Delay Cause
                  <textarea
                    required
                    rows={3}
                    maxLength={500}
                    value={delayDescription}
                    onChange={(event) => setDelayDescription(event.target.value)}
                    placeholder="e.g. Ghat road fog and slow convoy near Lambasingi."
                  />
                </label>

                <button type="submit" className="button button-primary" style={{ justifySelf: 'start' }} disabled={busy === 'delay'}>
                  <Clock3 size={15} /> {busy === 'delay' ? 'Submitting…' : 'Submit Delay Notice'}
                </button>
              </form>

              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Recent Delay & Incident Log</h2>
                    <p>Submitted crew and system delay reports.</p>
                  </div>
                  <span className="status-pill monitoring">
                    <i /> {incidents.length} record(s)
                  </span>
                </div>

                {incidents.length ? (
                  <div className="module-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Reference</th>
                          <th>Type</th>
                          <th>Route</th>
                          <th>Details</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {incidents.slice(0, 10).map((item) => (
                          <tr key={item._id}>
                            <td><strong>{item.reference}</strong></td>
                            <td>{titleCase(item.type)} ({titleCase(item.severity)})</td>
                            <td>{item.routeCode || '—'}</td>
                            <td title={item.description}>{item.description}</td>
                            <td><CrewStatusPill status={item.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state">
                    <Clock3 size={20} />
                    <strong>No delay or incident logs yet</strong>
                    <span>Submitted delays appear here immediately.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'incident' && (
            <div className="dashboard-grid">
              <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleIncidentSubmit}>
                <div className="panel-heading">
                  <div>
                    <h2>Report Breakdown or Operational Incident</h2>
                    <p>Log mechanical breakdowns, road hazards, or safety issues for depot dispatch.</p>
                  </div>
                  <Wrench size={18} style={{ color: '#0d9584' }} />
                </div>

                <div className="auth-row">
                  <label className="form-field">
                    Incident Type
                    <select
                      value={incidentForm.type}
                      onChange={(event) => setIncidentForm((prev) => ({ ...prev, type: event.target.value }))}
                    >
                      {INCIDENT_TYPES.map((type) => (
                        <option key={type} value={type}>{titleCase(type)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    Severity
                    <select
                      value={incidentForm.severity}
                      onChange={(event) => setIncidentForm((prev) => ({ ...prev, severity: event.target.value }))}
                    >
                      {INCIDENT_SEVERITIES.map((sev) => (
                        <option key={sev} value={sev}>{titleCase(sev)}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="form-field">
                  Route Code
                  <input
                    type="text"
                    maxLength={32}
                    value={incidentForm.routeCode}
                    onChange={(event) => setIncidentForm((prev) => ({ ...prev, routeCode: event.target.value }))}
                    placeholder="e.g. PDR-VSK-01"
                  />
                </label>

                <label className="form-field">
                  Incident / Breakdown Details
                  <textarea
                    required
                    rows={3}
                    maxLength={2000}
                    value={incidentForm.description}
                    onChange={(event) => setIncidentForm((prev) => ({ ...prev, description: event.target.value }))}
                    placeholder="Describe vehicle issue, nearest landmark, and whether spare bus is needed."
                  />
                </label>

                <button type="submit" className="button button-primary" style={{ justifySelf: 'start' }} disabled={busy === 'incident'}>
                  <AlertTriangle size={15} /> {busy === 'incident' ? 'Reporting…' : 'Report Incident'}
                </button>
              </form>

              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Reported Incidents Feed</h2>
                    <p>Includes admin status updates and resolution notes.</p>
                  </div>
                  <span className="status-pill monitoring">
                    <i /> {incidents.length} total
                  </span>
                </div>

                {incidents.length ? (
                  <div className="complaint-list" style={{ maxHeight: 420, overflowY: 'auto' }}>
                    {incidents.map((item) => (
                      <div key={item._id} className="complaint-card">
                        <div className="complaint-card-head">
                          <div>
                            <span className="pnr-badge">{item.reference}</span>
                            <h3>{titleCase(item.type)} · {titleCase(item.severity)}</h3>
                          </div>
                          <CrewStatusPill status={item.status} />
                        </div>
                        <p>{item.description}</p>
                        <div className="complaint-meta">
                          <span>Route: {item.routeCode || '—'}</span>
                          <span>Bus: {item.busId || '—'}</span>
                          <span>Logged: {formatDateTime(item.createdAt)}</span>
                        </div>
                        {item.resolutionNotes && (
                          <div className="admin-reply-box">
                            <strong>Admin Resolution Note</strong>
                            <p>{item.resolutionNotes}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <Wrench size={20} />
                    <strong>No incidents recorded</strong>
                    <span>Logged breakdowns and road incidents appear here.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'sos' && (
            <div className="dashboard-grid">
              <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start', borderColor: '#f3ccc6' }} onSubmit={handleSosSubmit}>
                <div className="panel-heading">
                  <div>
                    <h2>Crew SOS Emergency Alert</h2>
                    <p>Immediately alerts Administration Control Centre and attaches your bus/trip telemetry.</p>
                  </div>
                  <ShieldAlert size={20} style={{ color: '#c74238' }} />
                </div>

                <div className="inline-alert warning" style={{ margin: 0 }}>
                  <span>
                    Demonstration SOS alert is logged locally. For real-life emergencies dial <strong>112</strong> or APSRTC Helpline <strong>149</strong> / <strong>0866-2570005</strong>.
                  </span>
                </div>

                <div>
                  <small className="selection-kicker" style={{ marginBottom: 5 }}>EMERGENCY PRESETS</small>
                  <div className="chip-group">
                    {SOS_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`select-chip-btn ${sosMessage === preset ? 'active' : ''}`}
                        onClick={() => setSosMessage(preset)}
                      >
                        {preset.split('—')[0].trim()}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="form-field">
                  Severity
                  <select value={sosSeverity} onChange={(event) => setSosSeverity(event.target.value)}>
                    <option value="critical">Critical (Immediate Dispatch)</option>
                    <option value="high">High (Urgent Support)</option>
                  </select>
                </label>

                <label className="form-field">
                  Emergency Message & Exact Landmark
                  <textarea
                    required
                    rows={3}
                    maxLength={1000}
                    value={sosMessage}
                    onChange={(event) => setSosMessage(event.target.value)}
                    placeholder="State nature of emergency, passenger count, and ghat km marker or stop name."
                  />
                </label>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10, color: '#61757d' }}>
                  <LocateFixed size={14} />
                  <span>
                    Auto-attached: Bus {bus?.busNumber || '—'} · Trip {trip?.tripCode || '—'} ·{' '}
                    {Number.isFinite(bus?.location?.lat) ? `${bus.location.lat.toFixed(4)}, ${bus.location.lng.toFixed(4)}` : 'No GPS lock'}
                  </span>
                </div>

                {!sosConfirm ? (
                  <button
                    type="button"
                    className="button button-danger"
                    style={{ justifySelf: 'start' }}
                    onClick={() => setSosConfirm(true)}
                  >
                    <ShieldAlert size={15} /> Prepare Crew SOS Alert
                  </button>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <button type="submit" className="button button-danger" disabled={busy === 'sos'}>
                      <ShieldAlert size={15} /> {busy === 'sos' ? 'Sending SOS…' : 'Confirm & Send SOS Now'}
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => setSosConfirm(false)}>
                      Cancel
                    </button>
                  </div>
                )}
              </form>

              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Active & Recent SOS Alerts</h2>
                    <p>Live crew and passenger SOS feed shared with Control Centre.</p>
                  </div>
                  <span className="status-pill active">
                    <i /> {sosList.filter((s) => s.status === 'active').length} active
                  </span>
                </div>

                {sosList.length ? (
                  <div className="complaint-list" style={{ maxHeight: 420, overflowY: 'auto' }}>
                    {sosList.map((alert) => (
                      <div key={alert._id} className="complaint-card">
                        <div className="complaint-card-head">
                          <div>
                            <span className="pnr-badge">{alert.reference}</span>
                            <h3>{alert.reporterName || titleCase(alert.reporterRole)} · {titleCase(alert.severity)}</h3>
                          </div>
                          <CrewStatusPill status={alert.status} />
                        </div>
                        <p>{alert.message}</p>
                        <div className="complaint-meta">
                          <span>Route: {alert.routeCode || '—'}</span>
                          <span>Bus: {alert.busId || '—'}</span>
                          <span>Raised: {formatDateTime(alert.createdAt)}</span>
                        </div>
                        {alert.status !== 'resolved' && (
                          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                            {alert.status === 'active' && (
                              <button
                                type="button"
                                className="button button-secondary"
                                disabled={busy === `sos-${alert._id}`}
                                onClick={() => void handleSosStatus(alert, 'acknowledged')}
                              >
                                Acknowledge
                              </button>
                            )}
                            <button
                              type="button"
                              className="button button-primary"
                              disabled={busy === `sos-${alert._id}`}
                              onClick={() => void handleSosStatus(alert, 'resolved')}
                            >
                              Mark Resolved
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <LifeBuoy size={20} />
                    <strong>No SOS alerts</strong>
                    <span>Emergency alerts raised by crew or passengers appear here in real time.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <CrewSafetyNotice gpsSource={context?.gpsSource} />
        </>
      )}
    </div>
  );
}

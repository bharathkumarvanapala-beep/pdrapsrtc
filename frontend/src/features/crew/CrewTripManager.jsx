import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock3,
  MapPin,
  Minus,
  Play,
  Plus,
  Route,
  ShieldAlert,
  Square,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest, crewTripAction, updateTripOccupancy } from '../../lib/api.js';
import {
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewStatusPill,
  formatDateTime,
  formatTime,
  titleCase,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewTripManager() {
  const auth = useCrewAuth();
  const { context, loading, error, setError, refresh } = useCrewContext(auth.token);

  const trips = context?.trips ?? [];
  const bus = context?.bus;
  const route = context?.route;
  const crew = context?.crew;
  const depot = context?.depot;

  const [selectedTripId, setSelectedTripId] = useState('');
  const [currentStopName, setCurrentStopName] = useState('');
  const [customStopName, setCustomStopName] = useState('');
  const [boarded, setBoarded] = useState(0);
  const [alighted, setAlighted] = useState(0);
  const [occupancyCount, setOccupancyCount] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const activeTrip = useMemo(() => {
    if (selectedTripId) {
      const found = trips.find((item) => item._id === selectedTripId);
      if (found) return found;
    }
    return context?.trip || trips[0] || null;
  }, [context?.trip, selectedTripId, trips]);

  const stopOptions = useMemo(() => {
    if (route?.stops?.length) return route.stops;
    return [];
  }, [route?.stops]);

  useEffect(() => {
    if (activeTrip) {
      setOccupancyCount(activeTrip.occupancyCount ?? 0);
      setCurrentStopName(activeTrip.currentStopName || stopOptions[0] || '');
      setConfirmCancel(false);
    }
  }, [activeTrip?._id, activeTrip?.currentStopName, activeTrip?.occupancyCount, stopOptions]);

  const capacity = activeTrip?.capacity || bus?.capacity || 40;
  const occupancyPct = Math.min(100, Math.round((occupancyCount / Math.max(1, capacity)) * 100));

  async function handleTripTransition(action) {
    if (!activeTrip?._id) return;
    setBusy(action);
    setError('');
    setNotice('');
    try {
      await crewTripAction(activeTrip._id, action, {}, auth.token);
      setNotice(`Trip ${activeTrip.tripCode} updated (${titleCase(action)}).`);
      setConfirmCancel(false);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleUpdateStop(event) {
    event.preventDefault();
    if (!activeTrip?._id) return;
    const stopValue = (currentStopName === '__custom__' ? customStopName : currentStopName).trim();
    if (!stopValue) {
      setError('Select or enter the current stop name.');
      return;
    }
    setBusy('stop');
    setError('');
    setNotice('');
    try {
      await apiRequest(`/crew/trips/${encodeURIComponent(activeTrip._id)}/stop`, {
        method: 'POST',
        token: auth.token,
        body: JSON.stringify({
          currentStopName: stopValue,
          occupancyCount: Number(occupancyCount),
        }),
      });
      setNotice(`Current stop updated to ${stopValue}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function applyBoardAlightDelta(nextBoarded, nextAlighted) {
    setBoarded(nextBoarded);
    setAlighted(nextAlighted);
    const base = activeTrip?.occupancyCount ?? 0;
    const computed = Math.max(0, Math.min(capacity, base + nextBoarded - nextAlighted));
    setOccupancyCount(computed);
  }

  async function handleSaveOccupancy(event) {
    event.preventDefault();
    if (!activeTrip?._id) return;
    const stopValue = (currentStopName === '__custom__' ? customStopName : currentStopName).trim();
    setBusy('occupancy');
    setError('');
    setNotice('');
    try {
      await updateTripOccupancy(
        activeTrip._id,
        {
          occupancyCount: Math.max(0, Math.min(capacity, Number(occupancyCount))),
          ...(stopValue ? { currentStopName: stopValue } : {}),
          boarded: Number(boarded) || 0,
          alighted: Number(alighted) || 0,
        },
        auth.token,
      );
      setNotice(
        `Saved load: ${occupancyCount}/${capacity} passengers${stopValue ? ` at ${stopValue}` : ''}.`,
      );
      setBoarded(0);
      setAlighted(0);
      await refresh();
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
            CREW PORTAL · ACTIVE TRIP & OCCUPANCY
          </div>
          <h1>Trip & Stop Occupancy Manager</h1>
          <p>Start boarding, depart, log stop-by-stop passenger boarding/alighting, and complete your assigned trip.</p>
        </div>
        <div className="heading-actions">
          <Link className="button button-secondary" to="/crew/report-delay">
            <Clock3 size={15} /> Report Delay
          </Link>
          <Link className="button button-danger" to="/crew/report-incident">
            <ShieldAlert size={15} /> Report Incident
          </Link>
        </div>
      </div>

      <CrewAuthGate auth={auth} onSignedIn={() => void refresh()} />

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
            onRefresh={() => void refresh()}
            refreshing={loading}
          />

          {trips.length > 0 ? (
            <>
              <div className="panel" style={{ marginTop: 14, display: 'grid', gap: 14 }}>
                <div className="tracking-toolbar" style={{ marginBottom: 0 }}>
                  <label className="form-field">
                    Select Assigned Trip
                    <select
                      value={activeTrip?._id || ''}
                      onChange={(event) => setSelectedTripId(event.target.value)}
                    >
                      {trips.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.tripCode} · {item.routeId} · {titleCase(item.status)} (Dep {formatTime(item.scheduledDeparture)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="tracking-toolbar-meta">
                    {activeTrip?.status && <CrewStatusPill status={activeTrip.status} />}
                  </div>
                </div>

                {activeTrip && (
                  <>
                    <div className="tracking-info-grid" style={{ margin: 0 }}>
                      <div>
                        <span>Route & Service</span>
                        <strong>{route?.name || activeTrip.routeId} ({activeTrip.busType || 'Express'})</strong>
                      </div>
                      <div>
                        <span>Schedule / Delay</span>
                        <strong>
                          Dep {formatTime(activeTrip.scheduledDeparture)} · Est Arr {formatTime(activeTrip.estimatedArrival)}
                          {activeTrip.delayMinutes > 0 ? ` (+${activeTrip.delayMinutes}m delay)` : ''}
                        </strong>
                      </div>
                      <div>
                        <span>Current Stop</span>
                        <strong>{activeTrip.currentStopName || stopOptions[0] || 'Origin terminal'}</strong>
                      </div>
                      <div>
                        <span>Passenger Load</span>
                        <strong>{activeTrip.occupancyCount ?? 0} / {capacity} seats ({occupancyPct}%)</strong>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#4d656e', marginBottom: 5 }}>
                        <strong>Onboard Occupancy</strong>
                        <span>{occupancyCount} / {capacity} ({occupancyPct}%)</span>
                      </div>
                      <div className="journey-progress-track">
                        <i style={{ width: `${occupancyPct}%`, background: occupancyPct >= 90 ? '#d97b29' : '#0d9584' }} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9, alignItems: 'center' }}>
                      {activeTrip.status === 'scheduled' && (
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(busy)}
                          onClick={() => void handleTripTransition('boarding')}
                        >
                          <Users size={15} /> {busy === 'boarding' ? 'Updating…' : 'Mark Boarding'}
                        </button>
                      )}
                      {['scheduled', 'boarding', 'delayed'].includes(activeTrip.status) && (
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={Boolean(busy)}
                          onClick={() => void handleTripTransition('start')}
                        >
                          <Play size={15} /> {busy === 'start' ? 'Starting…' : activeTrip.status === 'delayed' ? 'Resume Trip' : 'Start Trip'}
                        </button>
                      )}
                      {['in_progress', 'delayed'].includes(activeTrip.status) && (
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={Boolean(busy)}
                          onClick={() => void handleTripTransition('complete')}
                        >
                          <Square size={14} /> {busy === 'complete' ? 'Completing…' : 'Complete Trip'}
                        </button>
                      )}
                      {['scheduled', 'boarding', 'in_progress', 'delayed'].includes(activeTrip.status) && !confirmCancel && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ color: '#a83930', borderColor: '#f1c7c2' }}
                          onClick={() => setConfirmCancel(true)}
                        >
                          <XCircle size={14} /> Cancel Trip
                        </button>
                      )}
                      {confirmCancel && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, background: '#fff1ef', padding: '5px 9px', borderRadius: 8 }}>
                          <span style={{ fontSize: 10, color: '#962f26', fontWeight: 700 }}>Confirm trip cancellation?</span>
                          <button
                            type="button"
                            className="button button-danger"
                            style={{ height: 28 }}
                            disabled={Boolean(busy)}
                            onClick={() => void handleTripTransition('cancel')}
                          >
                            {busy === 'cancel' ? 'Cancelling…' : 'Yes, Cancel'}
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ height: 28 }}
                            onClick={() => setConfirmCancel(false)}
                          >
                            Keep
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {activeTrip && (
                <div className="dashboard-grid" style={{ marginTop: 14 }}>
                  <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleUpdateStop}>
                    <div className="panel-heading">
                      <div>
                        <h2>Update Current Stop</h2>
                        <p>Record the latest stop reached on the corridor.</p>
                      </div>
                      <MapPin size={18} style={{ color: '#0d9584' }} />
                    </div>

                    <label className="form-field">
                      Current Stop
                      <select
                        value={currentStopName}
                        onChange={(event) => setCurrentStopName(event.target.value)}
                      >
                        {stopOptions.map((stop) => (
                          <option key={stop} value={stop}>{stop}</option>
                        ))}
                        <option value="__custom__">Other / Custom Stop Name…</option>
                      </select>
                    </label>

                    {currentStopName === '__custom__' && (
                      <label className="form-field">
                        Custom Stop Name
                        <input
                          type="text"
                          required
                          value={customStopName}
                          onChange={(event) => setCustomStopName(event.target.value)}
                          placeholder="e.g. Chodavaram Junction"
                        />
                      </label>
                    )}

                    <button type="submit" className="button button-secondary" style={{ justifySelf: 'start' }} disabled={Boolean(busy)}>
                      <MapPin size={14} /> {busy === 'stop' ? 'Saving stop…' : 'Update Current Stop'}
                    </button>
                  </form>

                  <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleSaveOccupancy}>
                    <div className="panel-heading">
                      <div>
                        <h2>Stop-by-Stop Boarding & Occupancy</h2>
                        <p>Log passengers boarded and alighted at the current stop (total capped at {capacity}).</p>
                      </div>
                      <Users size={18} style={{ color: '#0d9584' }} />
                    </div>

                    <div className="auth-row">
                      <div className="form-field">
                        <span>Boarded at stop</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ width: 34, padding: 0 }}
                            onClick={() => applyBoardAlightDelta(Math.max(0, boarded - 1), alighted)}
                            aria-label="Decrease boarded"
                          >
                            <Minus size={14} />
                          </button>
                          <input
                            type="number"
                            min="0"
                            max={capacity}
                            value={boarded}
                            onChange={(event) => applyBoardAlightDelta(Math.max(0, Number(event.target.value) || 0), alighted)}
                          />
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ width: 34, padding: 0 }}
                            onClick={() => applyBoardAlightDelta(boarded + 1, alighted)}
                            aria-label="Increase boarded"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="form-field">
                        <span>Alighted at stop</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ width: 34, padding: 0 }}
                            onClick={() => applyBoardAlightDelta(boarded, Math.max(0, alighted - 1))}
                            aria-label="Decrease alighted"
                          >
                            <Minus size={14} />
                          </button>
                          <input
                            type="number"
                            min="0"
                            max={capacity}
                            value={alighted}
                            onChange={(event) => applyBoardAlightDelta(boarded, Math.max(0, Number(event.target.value) || 0))}
                          />
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ width: 34, padding: 0 }}
                            onClick={() => applyBoardAlightDelta(boarded, alighted + 1)}
                            aria-label="Increase alighted"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <label className="form-field">
                      Total Onboard Occupancy (0 – {capacity})
                      <input
                        type="number"
                        min="0"
                        max={capacity}
                        value={occupancyCount}
                        onChange={(event) => setOccupancyCount(Math.max(0, Math.min(capacity, Number(event.target.value) || 0)))}
                      />
                    </label>

                    <button type="submit" className="button button-primary" style={{ justifySelf: 'start' }} disabled={Boolean(busy)}>
                      <CheckCircle2 size={15} /> {busy === 'occupancy' ? 'Saving load…' : 'Save Stop Occupancy'}
                    </button>
                  </form>
                </div>
              )}

              {activeTrip && (
                <div className="panel" style={{ marginTop: 14 }}>
                  <div className="panel-heading" style={{ marginBottom: 10 }}>
                    <div>
                      <h2>Stop-by-Stop Boarding Log</h2>
                      <p>Recorded boarding and alighting counts for {activeTrip.tripCode}.</p>
                    </div>
                    <span className="status-pill monitoring">
                      <i /> {(activeTrip.stopTimings ?? []).length} entries
                    </span>
                  </div>

                  {activeTrip.stopTimings?.length ? (
                    <div className="module-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Stop</th>
                            <th>Recorded At</th>
                            <th>Boarded</th>
                            <th>Alighted</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...activeTrip.stopTimings].reverse().map((entry, index) => (
                            <tr key={`${entry.stopName}-${index}`}>
                              <td><strong>{entry.stopName}</strong></td>
                              <td>{formatDateTime(entry.actualTime)}</td>
                              <td>+{entry.boarded ?? 0}</td>
                              <td>-{entry.alighted ?? 0}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty-state">
                      <Route size={20} />
                      <strong>No stop occupancy entries recorded yet</strong>
                      <span>Use the Stop-by-Stop Boarding form above after stopping safely.</span>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="panel empty-state" style={{ marginTop: 14 }}>
              <Route size={22} />
              <strong>No trips assigned to this crew profile</strong>
              <span>Ask Administration to assign a trip or switch crew profile.</span>
            </div>
          )}

          <CrewSafetyNotice gpsSource={context?.gpsSource} />
        </>
      )}
    </div>
  );
}

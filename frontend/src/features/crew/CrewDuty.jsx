import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, BusFront, CheckCircle2, Clock3, MapPin, Route, UserCheck } from 'lucide-react';
import { fetchCrewTrips, updateCrewDuty } from '../../lib/api.js';
import {
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewStatusPill,
  DUTY_STATUS_OPTIONS,
  SHIFT_OPTIONS,
  formatDateTime,
  formatTime,
  titleCase,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewDuty() {
  const auth = useCrewAuth();
  const { context, loading, error, setError, refresh } = useCrewContext(auth.token);
  const [trips, setTrips] = useState([]);
  const [dutyStatus, setDutyStatus] = useState('on_duty');
  const [shift, setShift] = useState('Morning');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const crew = context?.crew;
  const bus = context?.bus;
  const route = context?.route;
  const depot = context?.depot;

  useEffect(() => {
    if (crew) {
      setDutyStatus(crew.dutyStatus || 'on_duty');
      setShift(crew.shift || 'Morning');
    }
  }, [crew]);

  useEffect(() => {
    if (!auth.token) {
      setTrips([]);
      return;
    }
    fetchCrewTrips(auth.token)
      .then((res) => setTrips(res?.data ?? []))
      .catch(() => setTrips(context?.trips ?? []));
  }, [auth.token, context?.trips]);

  async function handleDutySubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateCrewDuty({ dutyStatus, shift }, auth.token);
      setNotice(`Duty updated: ${titleCase(dutyStatus)} · ${shift} shift.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            CREW PORTAL · DUTY & VEHICLE ASSIGNMENT
          </div>
          <h1>Duty, Profile & Assigned Bus</h1>
          <p>Review your employee profile, depot, check-in/break/check-out status, assigned vehicle, and shift trip schedule.</p>
        </div>
        <div className="heading-actions">
          <Link className="button button-primary" to="/crew/active-trip">
            <Route size={15} /> Active Trip Manager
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

          <div className="dashboard-grid" style={{ marginTop: 14 }}>
            <div className="panel" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              <div className="panel-heading">
                <div>
                  <h2>Crew Duty & Shift Control</h2>
                  <p>Check in at shift start, mark meal/rest break, or check out at depot handoff.</p>
                </div>
                {crew?.dutyStatus && <CrewStatusPill status={crew.dutyStatus} />}
              </div>

              <div className="tracking-info-grid" style={{ margin: 0 }}>
                <div>
                  <span>Employee ID</span>
                  <strong>{crew?.employeeCode || '—'}</strong>
                </div>
                <div>
                  <span>Role</span>
                  <strong>{titleCase(crew?.role || 'driver')}</strong>
                </div>
                <div>
                  <span>Last Check-In</span>
                  <strong>{formatDateTime(crew?.lastCheckInAt)}</strong>
                </div>
                <div>
                  <span>Last Check-Out</span>
                  <strong>{formatDateTime(crew?.lastCheckOutAt)}</strong>
                </div>
                <div>
                  <span>Home Depot</span>
                  <strong>{depot ? `${depot.name} (${depot.code})` : crew?.depotId || '—'}</strong>
                </div>
                <div>
                  <span>Depot Enquiry / Contact</span>
                  <strong>{depot?.phone || depot?.enquiryPhones?.[0] || crew?.phone || '—'}</strong>
                </div>
              </div>

              <form className="module-form" style={{ margin: 0 }} onSubmit={handleDutySubmit}>
                <label className="form-field">
                  Duty Status
                  <select value={dutyStatus} onChange={(event) => setDutyStatus(event.target.value)}>
                    {DUTY_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  Assigned Shift
                  <select value={shift} onChange={(event) => setShift(event.target.value)}>
                    {SHIFT_OPTIONS.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="button button-primary form-submit" disabled={saving}>
                  <CheckCircle2 size={15} /> {saving ? 'Saving duty…' : 'Update Duty Status'}
                </button>
              </form>
            </div>

            <div className="panel" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              <div className="panel-heading">
                <div>
                  <h2>Assigned Bus & Route</h2>
                  <p>Vehicle capacity, service class, corridor stops, and current operational status.</p>
                </div>
                {bus?.status && <CrewStatusPill status={bus.status} />}
              </div>

              {bus ? (
                <>
                  <div className="trip-action" style={{ margin: 0 }}>
                    <div>
                      <strong>{bus.busNumber} · {bus.registrationNumber}</strong>
                      <span>
                        {bus.busType || 'Express'} · Capacity {bus.capacity ?? 40} seats · Occupancy {bus.occupancyCount ?? 0} ({bus.occupancyPercent ?? 0}%)
                      </span>
                    </div>
                    <BusFront size={20} style={{ color: '#0d9584' }} />
                  </div>

                  <div className="tracking-info-grid" style={{ margin: 0 }}>
                    <div>
                      <span>Assigned Route</span>
                      <strong>{route ? `${route.code} · ${route.name}` : bus.routeId || 'Unassigned'}</strong>
                    </div>
                    <div>
                      <span>Corridor Type</span>
                      <strong>{route?.isGhat ? 'Ghat / Hill Section' : 'Standard Corridor'}</strong>
                    </div>
                    <div>
                      <span>Distance / Duration</span>
                      <strong>{route ? `${route.distanceKm} km · ~${route.estimatedDurationMins} min` : '—'}</strong>
                    </div>
                    <div>
                      <span>Amenities</span>
                      <strong>{bus.amenities?.length ? bus.amenities.join(', ') : 'Standard seating'}</strong>
                    </div>
                  </div>

                  {route?.stops?.length > 0 && (
                    <div>
                      <small className="selection-kicker" style={{ marginBottom: 6 }}>ORDERED ROUTE STOPS</small>
                      <div className="chip-group">
                        {route.stops.map((stopName, index) => (
                          <span key={`${stopName}-${index}`} className="select-chip-btn" style={{ cursor: 'default' }}>
                            {index + 1}. {stopName}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="empty-state">
                  <Building2 size={20} />
                  <strong>No bus currently assigned</strong>
                  <span>Contact your Depot Supervisor / Administration portal to assign a vehicle.</span>
                </div>
              )}
            </div>
          </div>

          <div className="panel" style={{ marginTop: 14 }}>
            <div className="panel-heading" style={{ marginBottom: 10 }}>
              <div>
                <h2>Assigned Shift Schedule & Trips</h2>
                <p>All trips linked to your employee profile or assigned bus.</p>
              </div>
              <span className="status-pill monitoring">
                <i /> {trips.length} trip(s)
              </span>
            </div>

            {trips.length ? (
              <div className="module-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Trip / Service</th>
                      <th>Route</th>
                      <th>Type & Direction</th>
                      <th>Scheduled Dep</th>
                      <th>Est. Arrival</th>
                      <th>Load</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trips.map((item) => (
                      <tr key={item._id}>
                        <td>
                          <strong>{item.tripCode}</strong>
                          {item.serviceNumber ? <div style={{ fontSize: 8, color: '#839298' }}>Svc {item.serviceNumber}</div> : null}
                        </td>
                        <td>{item.routeName || item.routeId}</td>
                        <td>{item.busType || 'Express'} · {titleCase(item.direction || 'forward')}</td>
                        <td>{formatTime(item.scheduledDeparture)}</td>
                        <td>{formatTime(item.estimatedArrival)}</td>
                        <td>{item.occupancyCount ?? 0} / {item.capacity ?? bus?.capacity ?? 40}</td>
                        <td><CrewStatusPill status={item.status} /></td>
                        <td>
                          <Link className="button button-secondary" style={{ height: 28, padding: '0 8px' }} to="/crew/active-trip">
                            <Clock3 size={12} /> Open
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <MapPin size={20} />
                <strong>No trips scheduled for this crew profile</strong>
                <span>Use the Administration portal to schedule a trip or switch demo crew profile.</span>
              </div>
            )}
          </div>

          <CrewSafetyNotice gpsSource={context?.gpsSource} />
        </>
      )}
    </div>
  );
}

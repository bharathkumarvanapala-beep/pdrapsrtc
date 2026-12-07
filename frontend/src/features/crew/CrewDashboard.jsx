import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bell,
  BusFront,
  Check,
  Clock3,
  Compass,
  LifeBuoy,
  Play,
  Radio,
  Route,
  ShieldAlert,
  TicketCheck,
  Users,
} from 'lucide-react';
import {
  crewTripAction,
  markNotificationRead,
  updateCrewDuty,
} from '../../lib/api.js';
import {
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewSosBanner,
  CrewStatusPill,
  DUTY_STATUS_OPTIONS,
  formatDateTime,
  formatTime,
  titleCase,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewDashboard() {
  const auth = useCrewAuth();
  const {
    context,
    notifications,
    setNotifications,
    assistance,
    sosAlerts,
    loading,
    error,
    setError,
    refresh,
  } = useCrewContext(auth.token);

  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState('');

  const crew = context?.crew;
  const bus = context?.bus;
  const trip = context?.trip;
  const route = context?.route;
  const depot = context?.depot;
  const trips = context?.trips ?? [];
  const openAssistance = assistance.filter((item) => item.status !== 'resolved');
  const unreadNotifs = notifications.filter((item) => !item.read);

  async function handleDutyQuickChange(dutyStatus) {
    setBusyAction(`duty-${dutyStatus}`);
    setError('');
    setNotice('');
    try {
      await updateCrewDuty({ dutyStatus }, auth.token);
      setNotice(`Duty status updated to ${titleCase(dutyStatus)}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  async function handleQuickTripAction(action) {
    if (!trip?._id) return;
    setBusyAction(`trip-${action}`);
    setError('');
    setNotice('');
    try {
      await crewTripAction(trip._id, action, {}, auth.token);
      setNotice(`Trip ${trip.tripCode} marked ${action === 'start' ? 'in progress' : action}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  async function handleMarkRead(id) {
    try {
      await markNotificationRead(id, auth.token);
      setNotifications((prev) =>
        prev.map((item) => (item._id === id || item.id === id ? { ...item, read: true } : item)),
      );
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            CREW PORTAL · SHIFT OVERVIEW
          </div>
          <h1>Crew Shift Dashboard</h1>
          <p>Focused operational workspace for APSRTC drivers and conductors — duty, active trip, boarding, and safety alerts.</p>
        </div>
        <div className="heading-actions">
          <div className="date-chip">
            <span className="live-pulse" />
            {context?.gpsSource === 'crew-gps' ? 'Device GPS active' : 'Simulated GPS feed'}
          </div>
          <Link className="button button-danger" to="/crew/safety">
            <ShieldAlert size={15} /> Crew SOS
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
          <CrewSosBanner alerts={sosAlerts} />
          <CrewIdentityStrip
            auth={auth}
            crew={crew}
            depot={depot}
            onRefresh={() => void refresh()}
            refreshing={loading}
          />

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-top">
                <span>Assigned Bus</span>
                <span className="stat-icon green"><BusFront size={16} /></span>
              </div>
              <div className="stat-value" style={{ fontSize: 19 }}>{bus?.busNumber || 'Unassigned'}</div>
              <div className="stat-foot">
                {bus ? `${bus.busType || 'Express'} · Cap ${bus.capacity ?? 40} · ${titleCase(bus.status)}` : 'No vehicle linked'}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Active Trip</span>
                <span className="stat-icon teal"><Route size={16} /></span>
              </div>
              <div className="stat-value" style={{ fontSize: 19 }}>{trip?.tripCode || 'None'}</div>
              <div className="stat-foot">
                {trip ? `${trip.routeId} · ${titleCase(trip.status)} (${trip.occupancyCount ?? 0}/${trip.capacity ?? bus?.capacity ?? 40})` : 'No active scheduled trip'}
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Passenger Assistance</span>
                <span className="stat-icon blue"><LifeBuoy size={16} /></span>
              </div>
              <div className="stat-value">{openAssistance.length}</div>
              <div className="stat-foot">Open assistance requests in queue</div>
            </div>

            <div className="stat-card">
              <div className="stat-top">
                <span>Unread Alerts</span>
                <span className="stat-icon amber"><Bell size={16} /></span>
              </div>
              <div className="stat-value">{unreadNotifs.length}</div>
              <div className="stat-foot">{trips.length} assigned trip(s) in shift roster</div>
            </div>
          </div>

          <div className="dashboard-grid">
            <div className="panel" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              <div className="panel-heading">
                <div>
                  <h2>Quick Duty & Trip Controls</h2>
                  <p>Update shift attendance or advance your current trip status when stationary.</p>
                </div>
                {crew?.dutyStatus && <CrewStatusPill status={crew.dutyStatus} />}
              </div>

              <div>
                <small className="selection-kicker" style={{ marginBottom: 6 }}>DUTY CHECK-IN / BREAK / CHECK-OUT</small>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {DUTY_STATUS_OPTIONS.slice(0, 3).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`button ${crew?.dutyStatus === option.value ? 'button-primary' : 'button-secondary'}`}
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleDutyQuickChange(option.value)}
                    >
                      {busyAction === `duty-${option.value}` ? 'Updating…' : option.label}
                    </button>
                  ))}
                </div>
              </div>

              {trip ? (
                <div className="trip-action" style={{ margin: 0, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{trip.tripCode} · {route?.name || trip.routeId}</strong>
                    <span>
                      Departs {formatTime(trip.scheduledDeparture)} · Stop: {trip.currentStopName || route?.stops?.[0] || 'Origin'} · Load: {trip.occupancyCount ?? 0}/{trip.capacity ?? bus?.capacity ?? 40}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {trip.status === 'scheduled' && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleQuickTripAction('boarding')}
                      >
                        Start Boarding
                      </button>
                    )}
                    {['scheduled', 'boarding', 'delayed'].includes(trip.status) && (
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleQuickTripAction('start')}
                      >
                        <Play size={14} /> {trip.status === 'delayed' ? 'Resume Trip' : 'Start Trip'}
                      </button>
                    )}
                    {['in_progress', 'delayed'].includes(trip.status) && (
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleQuickTripAction('complete')}
                      >
                        Complete Trip
                      </button>
                    )}
                    <Link className="button button-secondary" to="/crew/active-trip">
                      Manage Stops & Load
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="empty-state" style={{ padding: 18 }}>
                  <Compass size={20} />
                  <strong>No active trip in current shift</strong>
                  <span>View full roster in Duty & Assigned Bus.</span>
                </div>
              )}

              <div>
                <small className="selection-kicker" style={{ marginBottom: 8 }}>OPERATIONAL SHORTCUTS</small>
                <div className="passenger-action-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))' }}>
                  <Link className="passenger-action-card" to="/crew/assigned-bus">
                    <span><BusFront size={16} /></span>
                    <strong>Duty & Bus</strong>
                    <small>Profile, depot & roster</small>
                  </Link>
                  <Link className="passenger-action-card" to="/crew/active-trip">
                    <span><Users size={16} /></span>
                    <strong>Trip & Occupancy</strong>
                    <small>Stops, boarding & load</small>
                  </Link>
                  <Link className="passenger-action-card" to="/crew/operations">
                    <span><TicketCheck size={16} /></span>
                    <strong>PNR & Assistance</strong>
                    <small>Verify tickets & queue</small>
                  </Link>
                  <Link className="passenger-action-card" to="/crew/gps-status">
                    <span><Radio size={16} /></span>
                    <strong>GPS & Location</strong>
                    <small>Simulator & live ping</small>
                  </Link>
                  <Link className="passenger-action-card" to="/crew/report-delay">
                    <span><Clock3 size={16} /></span>
                    <strong>Report Delay</strong>
                    <small>Notify depot & riders</small>
                  </Link>
                  <Link className="passenger-action-card" to="/crew/report-incident">
                    <span><Activity size={16} /></span>
                    <strong>Breakdown / Safety</strong>
                    <small>Log incident or SOS</small>
                  </Link>
                </div>
              </div>
            </div>

            <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
              <div className="panel-heading">
                <div>
                  <h2>Operational Notifications</h2>
                  <p>Real-time advisories, passenger assistance pings, and depot alerts.</p>
                </div>
                <span className="status-pill monitoring">
                  <i /> {unreadNotifs.length} unread
                </span>
              </div>

              {notifications.length ? (
                <div className="saved-list" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  {notifications.slice(0, 12).map((item) => (
                    <div
                      key={item._id || item.id}
                      className="saved-item-card"
                      style={{
                        background: item.read ? '#fbfcfc' : '#f2faf8',
                        borderColor: item.read ? '#e9eff0' : '#bfe2da',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong>
                          {item.title}
                          {!item.read && <span style={{ color: '#0b8d7d', marginLeft: 6 }}>· NEW</span>}
                        </strong>
                        <small style={{ display: 'block', marginTop: 2 }}>{item.message}</small>
                        <small style={{ display: 'block', marginTop: 3 }}>
                          {titleCase(item.type || 'info')} · {formatDateTime(item.createdAt)}
                        </small>
                      </div>
                      {!item.read && (
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => void handleMarkRead(item._id || item.id)}
                        >
                          <Check size={13} /> Read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <Bell size={20} />
                  <strong>No notifications yet</strong>
                  <span>New delay, assistance, and dispatch notices appear here automatically.</span>
                </div>
              )}
            </div>
          </div>

          <CrewSafetyNotice gpsSource={context?.gpsSource} />
        </>
      )}
    </div>
  );
}

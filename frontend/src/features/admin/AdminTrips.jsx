import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, Edit3, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { createResource, deleteResource, fetchResource, updateResource } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  BUS_TYPES,
  DemoNoticeBanner,
  TRIP_STATUSES,
  formatDateTime,
  toDatetimeLocal,
  useAdminAuth,
} from './adminShared.jsx';

const emptyTripForm = () => ({
  tripCode: `DEMO-TRIP-${String(Math.floor(1000 + Math.random() * 9000))}`,
  serviceNumber: '',
  routeId: '',
  busId: '',
  crewId: '',
  depotId: '',
  busType: 'Express',
  direction: 'forward',
  scheduledDeparture: toDatetimeLocal(new Date(Date.now() + 30 * 60_000)),
  estimatedArrival: toDatetimeLocal(new Date(Date.now() + 150 * 60_000)),
  status: 'scheduled',
  delayMinutes: 0,
  delayReason: '',
  currentStopName: '',
  fare: 120,
  capacity: 40,
  occupancyCount: 0,
});

export default function AdminTrips() {
  const auth = useAdminAuth();
  const [trips, setTrips] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [crewList, setCrewList] = useState([]);
  const [depots, setDepots] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState(null);
  const [form, setForm] = useState(emptyTripForm);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tripsRes, routesRes, busesRes, depotsRes] = await Promise.allSettled([
        fetchResource('trips', {}, auth.token),
        fetchResource('routes', {}, auth.token),
        fetchResource('buses', {}, auth.token),
        fetchResource('depots', {}, auth.token),
      ]);
      if (tripsRes.status === 'fulfilled') setTrips(tripsRes.value?.data ?? []);
      if (routesRes.status === 'fulfilled') setRoutes(routesRes.value?.data ?? []);
      if (busesRes.status === 'fulfilled') setBuses(busesRes.value?.data ?? []);
      if (depotsRes.status === 'fulfilled') setDepots(depotsRes.value?.data ?? []);
      if (auth.token) {
        const crewRes = await fetchResource('crew', {}, auth.token).catch(() => null);
        if (crewRes?.data) setCrewList(crewRes.data);
      } else {
        setCrewList([]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const busById = useMemo(() => new Map(buses.map((b) => [b._id, b])), [buses]);
  const crewById = useMemo(() => new Map(crewList.map((c) => [c._id, c])), [crewList]);
  const depotById = useMemo(() => new Map(depots.map((d) => [d._id, d])), [depots]);
  const routeByCode = useMemo(() => new Map(routes.map((r) => [r.code, r])), [routes]);

  const filteredTrips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return trips.filter((trip) => {
      if (statusFilter !== 'all' && trip.status !== statusFilter) return false;
      if (routeFilter !== 'all' && trip.routeId !== routeFilter) return false;
      if (!q) return true;
      return [trip.tripCode, trip.serviceNumber, trip.routeId, trip.currentStopName, busById.get(trip.busId)?.busNumber]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [trips, query, statusFilter, routeFilter, busById]);

  function openCreate() {
    setEditingTrip(null);
    const defaultRoute = routes[0];
    const defaultBus = buses[0];
    const defaultCrew = crewList[0];
    setForm({
      ...emptyTripForm(),
      routeId: defaultRoute?.code ?? '',
      depotId: defaultRoute?.depotId ?? defaultBus?.depotId ?? '',
      busId: defaultBus?._id ?? '',
      crewId: defaultCrew?._id ?? '',
      busType: defaultBus?.busType ?? defaultRoute?.serviceType ?? 'Express',
      capacity: defaultBus?.capacity ?? 40,
      fare: defaultRoute ? Math.round((defaultRoute.baseFare ?? 15) + (defaultRoute.distanceKm ?? 30) * (defaultRoute.farePerKm ?? 1.2)) : 120,
    });
    setModalOpen(true);
  }

  function openEdit(trip) {
    setEditingTrip(trip);
    setForm({
      tripCode: trip.tripCode ?? '',
      serviceNumber: trip.serviceNumber ?? '',
      routeId: trip.routeId ?? '',
      busId: trip.busId ?? '',
      crewId: trip.crewId ?? '',
      depotId: trip.depotId ?? '',
      busType: trip.busType ?? 'Express',
      direction: trip.direction ?? 'forward',
      scheduledDeparture: toDatetimeLocal(trip.scheduledDeparture),
      estimatedArrival: toDatetimeLocal(trip.estimatedArrival),
      status: trip.status ?? 'scheduled',
      delayMinutes: Number(trip.delayMinutes ?? 0),
      delayReason: trip.delayReason ?? '',
      currentStopName: trip.currentStopName ?? '',
      fare: Number(trip.fare ?? 0),
      capacity: Number(trip.capacity ?? 40),
      occupancyCount: Number(trip.occupancyCount ?? 0),
    });
    setModalOpen(true);
  }

  function onRouteSelected(routeCode) {
    const route = routeByCode.get(routeCode);
    setForm((curr) => ({
      ...curr,
      routeId: routeCode,
      depotId: route?.depotId || curr.depotId,
      busType: route?.serviceType || curr.busType,
      fare: route ? Math.round((route.baseFare ?? 15) + (route.distanceKm ?? 30) * (route.farePerKm ?? 1.2)) : curr.fare,
    }));
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin before saving trips.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        tripCode: form.tripCode.trim(),
        serviceNumber: form.serviceNumber.trim(),
        routeId: form.routeId,
        busId: form.busId,
        crewId: form.crewId,
        depotId: form.depotId || null,
        busType: form.busType,
        direction: form.direction,
        scheduledDeparture: new Date(form.scheduledDeparture).toISOString(),
        ...(form.estimatedArrival ? { estimatedArrival: new Date(form.estimatedArrival).toISOString() } : {}),
        status: form.status,
        delayMinutes: Number(form.delayMinutes) || 0,
        delayReason: form.delayReason.trim(),
        currentStopName: form.currentStopName.trim(),
        fare: Number(form.fare) || 0,
        capacity: Math.max(1, Number(form.capacity) || 40),
        occupancyCount: Math.max(0, Number(form.occupancyCount) || 0),
      };
      if (editingTrip) {
        await updateResource('trips', editingTrip._id, payload, auth.token);
        setNotice(`Updated trip ${payload.tripCode}.`);
      } else {
        await createResource('trips', payload, auth.token);
        setNotice(`Scheduled trip ${payload.tripCode}.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelTrip(trip) {
    if (!auth.token) {
      setError('Sign in as Admin to cancel trips.');
      return;
    }
    if (!window.confirm(`Cancel scheduled trip ${trip.tripCode}?`)) return;
    setError('');
    setNotice('');
    try {
      await updateResource('trips', trip._id, { status: 'cancelled' }, auth.token);
      setNotice(`Trip ${trip.tripCode} marked cancelled.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(trip) {
    if (!auth.token) {
      setError('Sign in as Admin to delete trips.');
      return;
    }
    if (!window.confirm(`Delete trip ${trip.tripCode}?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('trips', trip._id, auth.token);
      setNotice(`Deleted trip ${trip.tripCode}.`);
      await loadAll();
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
            ADMINISTRATION PORTAL
          </div>
          <h1>Trips &amp; Schedule Dispatch</h1>
          <p>Create schedules, assign buses and crew, track delays/occupancy, or cancel trips.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Schedule trip
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search trips
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Trip code, bus, stop..." />
          </label>
          <label className="form-field">
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {TRIP_STATUSES.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Route
            <select value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)}>
              <option value="all">All routes</option>
              {routes.map((r) => (
                <option key={r._id} value={r.code}>{r.code} — {r.name}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Trip Schedules ({filteredTrips.length})</h2>
            <p>Each trip binds a route, bus, and crew member.</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Trip Code</th>
                <th>Route &amp; Direction</th>
                <th>Bus / Crew</th>
                <th>Depot</th>
                <th>Departure</th>
                <th>Load &amp; Fare</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTrips.map((trip) => {
                const bus = busById.get(trip.busId);
                const crew = crewById.get(trip.crewId);
                const depot = depotById.get(trip.depotId);
                return (
                  <tr key={trip._id}>
                    <td>
                      <div className="service-name">
                        <span className="service-icon"><ClipboardList size={14} /></span>
                        <div>
                          <strong>{trip.tripCode}</strong>
                          {trip.serviceNumber && <div style={{ fontSize: 8, color: '#849399' }}>Service #{trip.serviceNumber}</div>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <strong>{trip.routeId}</strong> · {trip.direction ?? 'forward'}
                      <div style={{ fontSize: 8, color: '#849399' }}>{trip.busType ?? 'Express'}</div>
                    </td>
                    <td>
                      <div>{bus ? bus.busNumber : trip.busId}</div>
                      <div style={{ fontSize: 8, color: '#849399' }}>{crew ? crew.displayName : trip.crewId}</div>
                    </td>
                    <td>{depot ? depot.name : trip.depotId || '—'}</td>
                    <td>
                      <div>{formatDateTime(trip.scheduledDeparture)}</div>
                      {trip.delayMinutes > 0 && <div style={{ fontSize: 8, color: '#c6842d' }}>+{trip.delayMinutes} min delay</div>}
                    </td>
                    <td>
                      {trip.occupancyCount ?? 0}/{trip.capacity ?? 40} · ₹{trip.fare ?? 0}
                    </td>
                    <td><AdminStatusPill status={trip.status} /></td>
                    <td className="module-actions">
                      <button type="button" className="row-arrow" aria-label={`Edit ${trip.tripCode}`} title="Edit trip" onClick={() => openEdit(trip)}>
                        <Edit3 size={14} />
                      </button>
                      {!['cancelled', 'completed'].includes(trip.status) && (
                        <button type="button" className="row-arrow" aria-label={`Cancel ${trip.tripCode}`} title="Cancel trip" onClick={() => void handleCancelTrip(trip)}>
                          <XCircle size={14} />
                        </button>
                      )}
                      <button type="button" className="row-arrow" aria-label={`Delete ${trip.tripCode}`} title="Delete trip" onClick={() => void handleDelete(trip)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredTrips.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>
                    No trips match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={modalOpen}
        title={editingTrip ? `Edit Trip · ${editingTrip.tripCode}` : 'Schedule New Trip'}
        subtitle="Assign route, bus, crew, departure time, capacity, and fare."
        onClose={() => setModalOpen(false)}
        width={760}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Trip code *
            <input required value={form.tripCode} onChange={(e) => setForm((c) => ({ ...c, tripCode: e.target.value }))} />
          </label>
          <label className="form-field">
            Service number (optional)
            <input value={form.serviceNumber} onChange={(e) => setForm((c) => ({ ...c, serviceNumber: e.target.value }))} placeholder="Unpublished / Demo ID" />
          </label>
          <label className="form-field">
            Route *
            <select required value={form.routeId} onChange={(e) => onRouteSelected(e.target.value)}>
              <option value="">Select route…</option>
              {routes.map((r) => (
                <option key={r._id} value={r.code}>{r.code} — {r.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Direction
            <select value={form.direction} onChange={(e) => setForm((c) => ({ ...c, direction: e.target.value }))}>
              <option value="forward">Forward</option>
              <option value="reverse">Reverse</option>
            </select>
          </label>
          <label className="form-field">
            Assigned bus *
            <select required value={form.busId} onChange={(e) => setForm((c) => ({ ...c, busId: e.target.value }))}>
              <option value="">Select bus…</option>
              {buses.map((b) => (
                <option key={b._id} value={b._id}>{b.busNumber} ({b.busType ?? 'Express'})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Assigned crew *
            <select required value={form.crewId} onChange={(e) => setForm((c) => ({ ...c, crewId: e.target.value }))}>
              <option value="">Select crew…</option>
              {crewList.map((member) => (
                <option key={member._id} value={member._id}>
                  {member.displayName} ({member.employeeCode} · {member.role})
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Depot
            <select value={form.depotId} onChange={(e) => setForm((c) => ({ ...c, depotId: e.target.value }))}>
              <option value="">Unassigned</option>
              {depots.map((d) => (
                <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Bus type
            <select value={form.busType} onChange={(e) => setForm((c) => ({ ...c, busType: e.target.value }))}>
              {BUS_TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Scheduled departure *
            <input type="datetime-local" required value={form.scheduledDeparture} onChange={(e) => setForm((c) => ({ ...c, scheduledDeparture: e.target.value }))} />
          </label>
          <label className="form-field">
            Estimated arrival
            <input type="datetime-local" value={form.estimatedArrival} onChange={(e) => setForm((c) => ({ ...c, estimatedArrival: e.target.value }))} />
          </label>
          <label className="form-field">
            Trip status
            <select value={form.status} onChange={(e) => setForm((c) => ({ ...c, status: e.target.value }))}>
              {TRIP_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Current stop name
            <input value={form.currentStopName} onChange={(e) => setForm((c) => ({ ...c, currentStopName: e.target.value }))} placeholder="e.g. Chodavaram" />
          </label>
          <label className="form-field">
            Fare (₹)
            <input type="number" min={0} value={form.fare} onChange={(e) => setForm((c) => ({ ...c, fare: e.target.value }))} />
          </label>
          <label className="form-field">
            Capacity
            <input type="number" min={1} max={100} value={form.capacity} onChange={(e) => setForm((c) => ({ ...c, capacity: e.target.value }))} />
          </label>
          <label className="form-field">
            Occupancy count
            <input type="number" min={0} value={form.occupancyCount} onChange={(e) => setForm((c) => ({ ...c, occupancyCount: e.target.value }))} />
          </label>
          <label className="form-field">
            Delay minutes
            <input type="number" min={0} value={form.delayMinutes} onChange={(e) => setForm((c) => ({ ...c, delayMinutes: e.target.value }))} />
          </label>
          <label className="form-field form-field-wide">
            Delay reason
            <input value={form.delayReason} onChange={(e) => setForm((c) => ({ ...c, delayReason: e.target.value }))} placeholder="Optional delay note" />
          </label>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingTrip ? 'Save changes (PATCH)' : 'Schedule trip'}
            </button>
            <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setModalOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

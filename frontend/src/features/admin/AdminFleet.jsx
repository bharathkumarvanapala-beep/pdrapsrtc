import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusFront, Edit3, Play, Plus, Radio, RefreshCw, Square, Trash2 } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import {
  controlSimulation,
  createResource,
  deleteResource,
  fetchFleet,
  fetchResource,
  fetchSimulationStatus,
  fetchSosAlerts,
  updateResource,
} from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  AMENITY_OPTIONS,
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  BUS_STATUSES,
  BUS_TYPES,
  DemoNoticeBanner,
  SosBanner,
  parseCsvList,
  useAdminAuth,
} from './adminShared.jsx';

const emptyBusForm = {
  busNumber: '',
  registrationNumber: '',
  routeId: '',
  depotId: '',
  crewId: '',
  busType: 'Express',
  capacity: 40,
  status: 'active',
  amenities: [],
};

export default function AdminFleet({ initialTab = 'buses' }) {
  const auth = useAdminAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(initialTab);
  const [buses, setBuses] = useState([]);
  const [fleetFeed, setFleetFeed] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [depots, setDepots] = useState([]);
  const [crewList, setCrewList] = useState([]);
  const [stops, setStops] = useState([]);
  const [sosAlerts, setSosAlerts] = useState([]);
  const [simStatus, setSimStatus] = useState({ enabled: null, intervalMs: 5000 });
  const [connection, setConnection] = useState('connecting');
  const [lastUpdate, setLastUpdate] = useState(null);
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [depotFilter, setDepotFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState(null);
  const [form, setForm] = useState(emptyBusForm);
  const [selectedBusId, setSelectedBusId] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const qParam = searchParams.get('q');
    if (qParam !== null) setQuery(qParam);
  }, [searchParams]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [busesRes, fleetRes, routesRes, stopsRes, depotsRes, simRes] = await Promise.allSettled([
        fetchResource('buses', {}, auth.token),
        fetchFleet(),
        fetchResource('routes', {}, auth.token),
        fetchResource('stops', {}, auth.token),
        fetchResource('depots', {}, auth.token),
        fetchSimulationStatus(),
      ]);
      if (busesRes.status === 'fulfilled') setBuses(busesRes.value?.data ?? []);
      if (fleetRes.status === 'fulfilled') {
        setFleetFeed(fleetRes.value?.data ?? []);
        setLastUpdate(new Date());
      }
      if (routesRes.status === 'fulfilled') setRoutes(routesRes.value?.data ?? []);
      if (stopsRes.status === 'fulfilled') setStops(stopsRes.value?.data ?? []);
      if (depotsRes.status === 'fulfilled') setDepots(depotsRes.value?.data ?? []);
      if (simRes.status === 'fulfilled' && simRes.value?.data) setSimStatus(simRes.value.data);

      if (auth.token) {
        const [crewRes, sosRes] = await Promise.allSettled([
          fetchResource('crew', {}, auth.token),
          fetchSosAlerts({}, auth.token),
        ]);
        if (crewRes.status === 'fulfilled') setCrewList(crewRes.value?.data ?? []);
        if (sosRes.status === 'fulfilled') setSosAlerts(sosRes.value?.data ?? []);
      } else {
        setCrewList([]);
        setSosAlerts([]);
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

  useEffect(() => {
    const socket = getDemoSocket('admin');
    const onConnect = () => setConnection('connected');
    const onDisconnect = () => setConnection('disconnected');
    const onPositions = (message) => {
      const updates = new Map((message.positions ?? []).map((item) => [String(item.busId), item]));
      setFleetFeed((current) =>
        current.map((bus) => (updates.has(String(bus._id)) ? { ...bus, ...updates.get(String(bus._id)), _id: bus._id } : bus)),
      );
      setBuses((current) =>
        current.map((bus) => (updates.has(String(bus._id)) ? { ...bus, ...updates.get(String(bus._id)), _id: bus._id } : bus)),
      );
      setLastUpdate(new Date(message.generatedAt ?? Date.now()));
    };
    const onRefresh = () => void loadAll();

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('fleet:positions', onPositions);
    socket.on('demo:data-updated', onRefresh);
    socket.on('sos:alert', onRefresh);
    socket.connect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('fleet:positions', onPositions);
      socket.off('demo:data-updated', onRefresh);
      socket.off('sos:alert', onRefresh);
      socket.disconnect();
    };
  }, [loadAll]);

  const depotById = useMemo(() => new Map(depots.map((d) => [d._id, d])), [depots]);
  const crewById = useMemo(() => new Map(crewList.map((c) => [c._id, c])), [crewList]);
  const routeByCode = useMemo(() => new Map(routes.map((r) => [r.code, r])), [routes]);
  const fleetById = useMemo(() => new Map(fleetFeed.map((b) => [b._id, b])), [fleetFeed]);

  const mergedBuses = useMemo(() => {
    const source = buses.length ? buses : fleetFeed;
    return source.map((bus) => {
      const live = fleetById.get(bus._id) ?? {};
      const route = routeByCode.get(bus.routeId);
      return {
        ...bus,
        ...live,
        routeName: live.routeName ?? route?.name ?? (bus.routeId || 'Unassigned'),
      };
    });
  }, [buses, fleetFeed, fleetById, routeByCode]);

  const filteredBuses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedBuses.filter((bus) => {
      if (statusFilter !== 'all' && bus.status !== statusFilter) return false;
      if (typeFilter !== 'all' && (bus.busType ?? 'Express') !== typeFilter) return false;
      if (depotFilter !== 'all' && (bus.depotId ?? '') !== depotFilter) return false;
      if (!q) return true;
      return [bus.busNumber, bus.registrationNumber, bus.routeId, bus.routeName, bus.busType]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [mergedBuses, query, statusFilter, typeFilter, depotFilter]);

  const selectedBus = useMemo(
    () => mergedBuses.find((b) => b._id === selectedBusId) ?? null,
    [mergedBuses, selectedBusId],
  );
  const selectedRoute = selectedBus ? routeByCode.get(selectedBus.routeId) ?? null : null;

  function openCreate() {
    setEditingBus(null);
    setForm(emptyBusForm);
    setModalOpen(true);
  }

  function openEdit(bus) {
    setEditingBus(bus);
    setForm({
      busNumber: bus.busNumber ?? '',
      registrationNumber: bus.registrationNumber ?? '',
      routeId: bus.routeId ?? '',
      depotId: bus.depotId ?? '',
      crewId: bus.crewId ?? '',
      busType: bus.busType ?? 'Express',
      capacity: Number(bus.capacity ?? 40),
      status: bus.status ?? 'active',
      amenities: Array.isArray(bus.amenities) ? bus.amenities : parseCsvList(bus.amenities),
    });
    setModalOpen(true);
  }

  function toggleAmenity(amenity) {
    setForm((curr) => ({
      ...curr,
      amenities: curr.amenities.includes(amenity)
        ? curr.amenities.filter((item) => item !== amenity)
        : [...curr.amenities, amenity],
    }));
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin before saving bus records.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        busNumber: form.busNumber.trim(),
        registrationNumber: form.registrationNumber.trim(),
        routeId: form.routeId.trim(),
        depotId: form.depotId || null,
        crewId: form.crewId || null,
        busType: form.busType,
        capacity: Number(form.capacity) || 40,
        status: form.status,
        amenities: form.amenities,
      };
      if (editingBus) {
        await updateResource('buses', editingBus._id, payload, auth.token);
        setNotice(`Updated bus ${payload.busNumber}.`);
      } else {
        await createResource('buses', { ...payload, speedKph: 0, occupancyPercent: 0 }, auth.token);
        setNotice(`Created bus ${payload.busNumber} in the demonstration fleet.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(bus) {
    if (!auth.token) {
      setError('Sign in as Admin to delete buses.');
      return;
    }
    if (!window.confirm(`Delete bus ${bus.busNumber} (${bus.registrationNumber})?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('buses', bus._id, auth.token);
      setNotice(`Deleted bus ${bus.busNumber}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleSimulation(action) {
    if (!auth.token) {
      setError('Sign in as Admin to control the GPS simulator.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await controlSimulation(action, auth.token);
      if (res?.data) setSimStatus(res.data);
      setNotice(`Simulated GPS feed ${action === 'start' ? 'started' : 'stopped'}.`);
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
          <h1>{tab === 'live' ? 'Live Fleet & GPS Simulator' : 'Fleet & Bus Management'}</h1>
          <p>Manage APSRTC demonstration buses, depot/crew allocation, vehicle types, and simulated GPS feeds.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add bus
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <SosBanner alerts={sosAlerts} onAction={() => navigate('/admin/incidents')} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`button ${tab === 'live' ? 'button-primary' : ''}`}
          style={tab === 'live' ? undefined : { background: '#fff', border: '1px solid #dfe7ea', color: '#2a4552' }}
          onClick={() => setTab('live')}
        >
          <Radio size={14} /> Live Fleet &amp; Simulator
        </button>
        <button
          type="button"
          className={`button ${tab === 'buses' ? 'button-primary' : ''}`}
          style={tab === 'buses' ? undefined : { background: '#fff', border: '1px solid #dfe7ea', color: '#2a4552' }}
          onClick={() => setTab('buses')}
        >
          <BusFront size={14} /> Buses CRUD ({mergedBuses.length})
        </button>
      </div>

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search fleet
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Bus no., registration, route..."
            />
          </label>
          <label className="form-field">
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {BUS_STATUSES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Service type
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="all">All bus types</option>
              {BUS_TYPES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Depot
            <select value={depotFilter} onChange={(e) => setDepotFilter(e.target.value)}>
              <option value="all">All depots</option>
              {depots.map((depot) => (
                <option key={depot._id} value={depot._id}>{depot.name} ({depot.code})</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {tab === 'live' && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div className="live-heading" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
            <div>
              <h2>Simulated Live Fleet Map</h2>
              <p>
                {lastUpdate ? `Last telemetry tick: ${lastUpdate.toLocaleTimeString()}` : 'Waiting for telemetry'} · Click a vehicle to highlight its route.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className={`connection-pill ${connection}`}>
                <span /> Socket {connection}
              </div>
              <div className={`connection-pill ${simStatus.enabled ? 'connected' : 'disconnected'}`}>
                <span /> Simulator {simStatus.enabled ? 'running' : simStatus.enabled === false ? 'stopped' : 'checking'}
              </div>
              <button
                type="button"
                className="button button-primary"
                style={{ height: 30, fontSize: 9 }}
                onClick={() => void toggleSimulation(simStatus.enabled ? 'stop' : 'start')}
              >
                {simStatus.enabled ? <><Square size={12} /> Stop simulator</> : <><Play size={12} /> Start simulator</>}
              </button>
            </div>
          </div>

          <MapShell
            buses={filteredBuses}
            stops={selectedRoute ? stops.filter((s) => s.routeCodes?.includes(selectedRoute.code)) : []}
            selectedRoute={selectedRoute}
            focusLocation={selectedBus?.location}
            height="360px"
            showLegend
            tag="SIMULATED GPS · DEMO TELEMETRY"
            onSelectBus={(bus) => setSelectedBusId(bus._id)}
          />

          {selectedBus && (
            <div className="trip-action" style={{ marginTop: 12, marginBottom: 0 }}>
              <div>
                <strong>{selectedBus.busNumber} · {selectedBus.busType ?? 'Express'}</strong>
                <span>
                  Route: {selectedBus.routeName} ({selectedBus.routeId || 'Unassigned'}) · Speed: {selectedBus.speedKph ?? 0} km/h · Occupancy: {selectedBus.occupancyPercent ?? 0}% · Source: {selectedBus.gpsSource ?? selectedBus.location?.source ?? 'simulated'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="button" style={{ background: '#f4f8f9', border: '1px solid #dbe6e8', color: '#24414d' }} onClick={() => setSelectedBusId('')}>
                  Clear focus
                </button>
                <button type="button" className="button button-primary" onClick={() => openEdit(selectedBus)}>
                  <Edit3 size={13} /> Edit bus
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Fleet Directory ({filteredBuses.length})</h2>
            <p>Assign depot, crew, service type, capacity, and route code for each vehicle.</p>
          </div>
        </div>

        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bus Number</th>
                <th>Registration</th>
                <th>Type &amp; Cap</th>
                <th>Depot</th>
                <th>Route</th>
                <th>Crew</th>
                <th>Status</th>
                <th>Telemetry (Sim)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBuses.map((bus) => {
                const depot = depotById.get(bus.depotId);
                const crew = crewById.get(bus.crewId);
                return (
                  <tr key={bus._id}>
                    <td><strong>{bus.busNumber}</strong></td>
                    <td className="bus-code">{bus.registrationNumber}</td>
                    <td>{bus.busType ?? 'Express'} · {bus.capacity ?? 40} seats</td>
                    <td>{depot ? `${depot.name} (${depot.code})` : bus.depotId || 'Unassigned'}</td>
                    <td>{bus.routeId ? `${bus.routeId} · ${bus.routeName}` : 'Unassigned'}</td>
                    <td>{crew ? `${crew.displayName} (${crew.employeeCode})` : bus.crewId || 'Unassigned'}</td>
                    <td><AdminStatusPill status={bus.status} /></td>
                    <td>
                      {bus.speedKph ?? 0} km/h · {bus.occupancyPercent ?? 0}% ·{' '}
                      <span className="source-label">{bus.gpsSource ?? bus.location?.source ?? 'simulated'}</span>
                    </td>
                    <td className="module-actions">
                      <button type="button" className="row-arrow" aria-label={`Edit ${bus.busNumber}`} title="Edit bus" onClick={() => openEdit(bus)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="row-arrow" aria-label={`Delete ${bus.busNumber}`} title="Delete bus" onClick={() => void handleDelete(bus)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredBuses.length && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>
                    No buses match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={modalOpen}
        title={editingBus ? `Edit Bus · ${editingBus.busNumber}` : 'Add Demonstration Bus'}
        subtitle="Changes persist to the backend repository (MongoDB or local demo memory)."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Bus number *
            <input
              required
              value={form.busNumber}
              onChange={(e) => setForm((c) => ({ ...c, busNumber: e.target.value }))}
              placeholder="e.g. AP 31 Z 4102"
            />
          </label>
          <label className="form-field">
            Registration number *
            <input
              required
              value={form.registrationNumber}
              onChange={(e) => setForm((c) => ({ ...c, registrationNumber: e.target.value }))}
              placeholder="e.g. AP31Z4102"
            />
          </label>
          <label className="form-field">
            Service / Bus type
            <select value={form.busType} onChange={(e) => setForm((c) => ({ ...c, busType: e.target.value }))}>
              {BUS_TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Seating capacity (10–100)
            <input
              type="number"
              min={10}
              max={100}
              required
              value={form.capacity}
              onChange={(e) => setForm((c) => ({ ...c, capacity: e.target.value }))}
            />
          </label>
          <label className="form-field">
            Depot
            <select value={form.depotId} onChange={(e) => setForm((c) => ({ ...c, depotId: e.target.value }))}>
              <option value="">Unassigned</option>
              {depots.map((depot) => (
                <option key={depot._id} value={depot._id}>{depot.name} ({depot.code})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Assigned route
            <select value={form.routeId} onChange={(e) => setForm((c) => ({ ...c, routeId: e.target.value }))}>
              <option value="">Unassigned</option>
              {routes.map((route) => (
                <option key={route._id} value={route.code}>{route.code} — {route.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Assigned crew
            <select value={form.crewId} onChange={(e) => setForm((c) => ({ ...c, crewId: e.target.value }))}>
              <option value="">Unassigned</option>
              {crewList.map((member) => (
                <option key={member._id} value={member._id}>
                  {member.displayName} ({member.employeeCode} · {member.role})
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Operational status
            <select value={form.status} onChange={(e) => setForm((c) => ({ ...c, status: e.target.value }))}>
              {BUS_STATUSES.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>

          <div className="form-field form-field-wide">
            <span>Amenities</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {AMENITY_OPTIONS.map((amenity) => {
                const checked = form.amenities.includes(amenity);
                return (
                  <label
                    key={amenity}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '5px 9px',
                      borderRadius: 6,
                      border: `1px solid ${checked ? '#0d9584' : '#dce5e8'}`,
                      background: checked ? '#eaf7f4' : '#fff',
                      fontSize: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAmenity(amenity)}
                      style={{ width: 'auto', minHeight: 'auto' }}
                    />
                    {amenity}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingBus ? 'Save changes (PATCH)' : 'Create bus'}
            </button>
            <button
              type="button"
              className="button"
              style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

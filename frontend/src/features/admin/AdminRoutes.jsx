import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Mountain, Plus, RefreshCw, Route as RouteIcon, Trash2 } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import { createResource, deleteResource, fetchResource, updateResource } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  BUS_TYPES,
  DemoNoticeBanner,
  parseCsvList,
  toCsvList,
  useAdminAuth,
} from './adminShared.jsx';

const emptyRouteForm = {
  code: '',
  name: '',
  origin: '',
  destination: '',
  via: '',
  depotId: '',
  distanceKm: 50,
  estimatedDurationMins: 90,
  serviceType: 'Express',
  busTypes: ['Express'],
  isGhat: false,
  baseFare: 15,
  farePerKm: 1.2,
  stops: [],
  path: [],
  timetables: [],
  active: true,
};

export default function AdminRoutes() {
  const auth = useAdminAuth();
  const [routes, setRoutes] = useState([]);
  const [depots, setDepots] = useState([]);
  const [allStops, setAllStops] = useState([]);
  const [query, setQuery] = useState('');
  const [ghatFilter, setGhatFilter] = useState('all');
  const [activeFilter, setActiveFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState(null);
  const [form, setForm] = useState(emptyRouteForm);
  const [newStopInput, setNewStopInput] = useState('');
  const [ttDraft, setTtDraft] = useState({ departureTime: '06:00', arrivalTime: '', busType: 'Express', serviceNumber: '', verified: false, note: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [routesRes, depotsRes, stopsRes] = await Promise.allSettled([
        fetchResource('routes', {}, auth.token),
        fetchResource('depots', {}, auth.token),
        fetchResource('stops', {}, auth.token),
      ]);
      if (routesRes.status === 'fulfilled') setRoutes(routesRes.value?.data ?? []);
      if (depotsRes.status === 'fulfilled') setDepots(depotsRes.value?.data ?? []);
      if (stopsRes.status === 'fulfilled') setAllStops(stopsRes.value?.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const depotById = useMemo(() => new Map(depots.map((d) => [d._id, d])), [depots]);
  const stopByName = useMemo(
    () => new Map(allStops.map((s) => [s.name.toLowerCase(), s])),
    [allStops],
  );

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((route) => {
      if (ghatFilter === 'ghat' && !route.isGhat) return false;
      if (ghatFilter === 'plain' && route.isGhat) return false;
      if (activeFilter === 'active' && route.active === false) return false;
      if (activeFilter === 'inactive' && route.active !== false) return false;
      if (!q) return true;
      return [route.code, route.name, route.origin, route.destination, ...(route.via ?? []), ...(route.stops ?? [])]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [routes, query, ghatFilter, activeFilter]);

  function openCreate() {
    setEditingRoute(null);
    setForm(emptyRouteForm);
    setNewStopInput('');
    setModalOpen(true);
  }

  function openEdit(route) {
    setEditingRoute(route);
    setForm({
      code: route.code ?? '',
      name: route.name ?? '',
      origin: route.origin ?? '',
      destination: route.destination ?? '',
      via: toCsvList(route.via),
      depotId: route.depotId ?? '',
      distanceKm: Number(route.distanceKm ?? 0),
      estimatedDurationMins: Number(route.estimatedDurationMins ?? 60),
      serviceType: route.serviceType ?? 'Express',
      busTypes: Array.isArray(route.busTypes) && route.busTypes.length ? route.busTypes : [route.serviceType ?? 'Express'],
      isGhat: Boolean(route.isGhat),
      baseFare: Number(route.baseFare ?? 15),
      farePerKm: Number(route.farePerKm ?? 1.2),
      stops: Array.isArray(route.stops) ? [...route.stops] : [],
      path: Array.isArray(route.path) ? route.path.map((pt) => ({ lat: Number(pt.lat), lng: Number(pt.lng) })) : [],
      timetables: Array.isArray(route.timetables) ? [...route.timetables] : [],
      active: route.active !== false,
    });
    setNewStopInput('');
    setModalOpen(true);
  }

  function toggleBusType(type) {
    setForm((curr) => ({
      ...curr,
      busTypes: curr.busTypes.includes(type)
        ? curr.busTypes.filter((item) => item !== type)
        : [...curr.busTypes, type],
    }));
  }

  function addOrderedStop(name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setForm((curr) => {
      const nextStops = [...curr.stops, trimmed];
      const matched = stopByName.get(trimmed.toLowerCase());
      const nextPath = matched?.location?.lat && matched?.location?.lng
        ? [...curr.path, { lat: matched.location.lat, lng: matched.location.lng }]
        : curr.path;
      return { ...curr, stops: nextStops, path: nextPath };
    });
    setNewStopInput('');
  }

  function moveStop(index, delta) {
    setForm((curr) => {
      const target = index + delta;
      if (target < 0 || target >= curr.stops.length) return curr;
      const copy = [...curr.stops];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return { ...curr, stops: copy };
    });
  }

  function removeStop(index) {
    setForm((curr) => ({
      ...curr,
      stops: curr.stops.filter((_, idx) => idx !== index),
    }));
  }

  function rebuildPathFromStops() {
    const coords = form.stops
      .map((name) => stopByName.get(String(name).toLowerCase())?.location)
      .filter((loc) => Number.isFinite(loc?.lat) && Number.isFinite(loc?.lng))
      .map((loc) => ({ lat: loc.lat, lng: loc.lng }));
    setForm((curr) => ({ ...curr, path: coords }));
  }

  function addTimetableEntry() {
    if (!ttDraft.departureTime.trim()) return;
    setForm((curr) => ({
      ...curr,
      timetables: [...curr.timetables, { ...ttDraft, departureTime: ttDraft.departureTime.trim() }],
    }));
    setTtDraft({ departureTime: '08:00', arrivalTime: '', busType: form.serviceType || 'Express', serviceNumber: '', verified: false, note: '' });
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin before saving routes.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        via: parseCsvList(form.via),
        depotId: form.depotId || null,
        distanceKm: Number(form.distanceKm) || 0,
        estimatedDurationMins: Math.max(1, Number(form.estimatedDurationMins) || 60),
        serviceType: form.serviceType,
        busTypes: form.busTypes.length ? form.busTypes : [form.serviceType],
        isGhat: Boolean(form.isGhat),
        baseFare: Number(form.baseFare) || 0,
        farePerKm: Number(form.farePerKm) || 0,
        stops: form.stops,
        path: form.path,
        timetables: form.timetables,
        active: Boolean(form.active),
      };
      if (editingRoute) {
        await updateResource('routes', editingRoute._id, payload, auth.token);
        setNotice(`Updated route ${payload.code} (${payload.name}).`);
      } else {
        await createResource('routes', payload, auth.token);
        setNotice(`Created route ${payload.code} (${payload.name}).`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(route) {
    if (!auth.token) {
      setError('Sign in as Admin to delete routes.');
      return;
    }
    if (!window.confirm(`Delete route ${route.code} (${route.name})?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('routes', route._id, auth.token);
      setNotice(`Deleted route ${route.code}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  const previewPolylines = useMemo(
    () =>
      form.path.length > 1
        ? [{ id: 'edit-route', positions: form.path, color: form.isGhat ? '#d7794d' : '#0d9584', weight: 5, label: form.name || form.code }]
        : [],
    [form.path, form.isGhat, form.name, form.code],
  );

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Routes, Fares &amp; Timetables</h1>
          <p>Manage corridor stops, ghat-road flags, polylines, fare rules, and timetable schedules.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add route
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search routes
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Code, origin, destination, stop..." />
          </label>
          <label className="form-field">
            Terrain
            <select value={ghatFilter} onChange={(e) => setGhatFilter(e.target.value)}>
              <option value="all">All corridors</option>
              <option value="ghat">Ghat road only</option>
              <option value="plain">Plains / highway only</option>
            </select>
          </label>
          <label className="form-field">
            Status
            <select value={activeFilter} onChange={(e) => setActiveFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Corridors ({filteredRoutes.length})</h2>
            <p>Supports Paderu ghat corridors, regional routes, and multi-stop path editing.</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Route &amp; Corridor</th>
                <th>Depot</th>
                <th>Distance / Time</th>
                <th>Fare Rule</th>
                <th>Stops &amp; Timetables</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRoutes.map((route) => {
                const depot = depotById.get(route.depotId);
                return (
                  <tr key={route._id}>
                    <td>
                      <strong>{route.code}</strong>
                      {route.isGhat && (
                        <div style={{ marginTop: 3 }}>
                          <span className="status-pill delayed" title="Ghat road corridor">
                            <Mountain size={10} /> Ghat
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="service-name">
                        <span className="service-icon"><RouteIcon size={14} /></span>
                        <div style={{ display: 'grid', gap: 2 }}>
                          <strong>{route.name}</strong>
                          <span style={{ fontSize: 8, color: '#839298' }}>
                            {route.origin} → {route.destination}
                            {route.via?.length ? ` · via ${route.via.join(', ')}` : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>{depot ? depot.name : route.depotId || '—'}</td>
                    <td>{route.distanceKm ?? 0} km · {route.estimatedDurationMins ?? 0} min</td>
                    <td>
                      ₹{route.baseFare ?? 15} + ₹{route.farePerKm ?? 1.2}/km
                      <div style={{ fontSize: 8, color: '#829197' }}>
                        {(route.busTypes?.length ? route.busTypes : [route.serviceType ?? 'Express']).join(', ')}
                      </div>
                    </td>
                    <td>
                      {route.stops?.length ?? 0} stops · {route.path?.length ?? 0} pts · {route.timetables?.length ?? 0} slots
                    </td>
                    <td><AdminStatusPill status={route.active === false ? 'offline' : 'active'} /></td>
                    <td className="module-actions">
                      <button type="button" className="row-arrow" aria-label={`Edit ${route.code}`} onClick={() => openEdit(route)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="row-arrow" aria-label={`Delete ${route.code}`} onClick={() => void handleDelete(route)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredRoutes.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>
                    No routes match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={modalOpen}
        title={editingRoute ? `Edit Route · ${editingRoute.code}` : 'Create Route'}
        subtitle="Configure ordered stops, polyline path, fare rule, ghat flag, and timetable slots."
        onClose={() => setModalOpen(false)}
        width={820}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Route code *
            <input required value={form.code} onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))} placeholder="e.g. PDR-VSK-01" />
          </label>
          <label className="form-field">
            Route name *
            <input required value={form.name} onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))} placeholder="e.g. Paderu - Visakhapatnam" />
          </label>
          <label className="form-field">
            Origin *
            <input required value={form.origin} onChange={(e) => setForm((c) => ({ ...c, origin: e.target.value }))} placeholder="e.g. Paderu" />
          </label>
          <label className="form-field">
            Destination *
            <input required value={form.destination} onChange={(e) => setForm((c) => ({ ...c, destination: e.target.value }))} placeholder="e.g. Visakhapatnam" />
          </label>
          <label className="form-field">
            Via (comma-separated)
            <input value={form.via} onChange={(e) => setForm((c) => ({ ...c, via: e.target.value }))} placeholder="e.g. Chodavaram, Pendurthi, NAD" />
          </label>
          <label className="form-field">
            Managing depot
            <select value={form.depotId} onChange={(e) => setForm((c) => ({ ...c, depotId: e.target.value }))}>
              <option value="">Unassigned</option>
              {depots.map((d) => (
                <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Distance (km) *
            <input type="number" min={0} step="any" required value={form.distanceKm} onChange={(e) => setForm((c) => ({ ...c, distanceKm: e.target.value }))} />
          </label>
          <label className="form-field">
            Duration (mins) *
            <input type="number" min={1} required value={form.estimatedDurationMins} onChange={(e) => setForm((c) => ({ ...c, estimatedDurationMins: e.target.value }))} />
          </label>
          <label className="form-field">
            Base fare (₹)
            <input type="number" min={0} step="any" value={form.baseFare} onChange={(e) => setForm((c) => ({ ...c, baseFare: e.target.value }))} />
          </label>
          <label className="form-field">
            Fare per km (₹)
            <input type="number" min={0} step="0.1" value={form.farePerKm} onChange={(e) => setForm((c) => ({ ...c, farePerKm: e.target.value }))} />
          </label>
          <label className="form-field">
            Primary service type
            <select value={form.serviceType} onChange={(e) => setForm((c) => ({ ...c, serviceType: e.target.value }))}>
              {BUS_TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
          <div className="form-field" style={{ justifyContent: 'center' }}>
            <span>Corridor flags</span>
            <div style={{ display: 'flex', gap: 14, marginTop: 6 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <input type="checkbox" checked={form.isGhat} onChange={(e) => setForm((c) => ({ ...c, isGhat: e.target.checked }))} style={{ width: 'auto', minHeight: 'auto' }} />
                Ghat road
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <input type="checkbox" checked={form.active} onChange={(e) => setForm((c) => ({ ...c, active: e.target.checked }))} style={{ width: 'auto', minHeight: 'auto' }} />
                Active
              </label>
            </div>
          </div>

          <div className="form-field form-field-wide">
            <span>Supported bus types</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {BUS_TYPES.map((type) => {
                const checked = form.busTypes.includes(type);
                return (
                  <label
                    key={type}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: `1px solid ${checked ? '#0d9584' : '#dce5e8'}`,
                      background: checked ? '#eaf7f4' : '#fff',
                      fontSize: 10,
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleBusType(type)} style={{ width: 'auto', minHeight: 'auto' }} />
                    {type}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="form-field form-field-wide">
            <span>Ordered stops ({form.stops.length})</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                list="admin-route-stop-options"
                value={newStopInput}
                onChange={(e) => setNewStopInput(e.target.value)}
                placeholder="Type or select stop name (e.g. Paderu Bus Station)"
              />
              <datalist id="admin-route-stop-options">
                {allStops.map((s) => (
                  <option key={s._id} value={s.name} />
                ))}
              </datalist>
              <button
                type="button"
                className="button button-primary"
                onClick={() => addOrderedStop(newStopInput)}
              >
                Add stop
              </button>
            </div>
            {form.stops.length > 0 && (
              <div style={{ display: 'grid', gap: 5, marginTop: 6 }}>
                {form.stops.map((stopName, index) => (
                  <div
                    key={`${stopName}-${index}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      background: '#fff',
                      border: '1px solid #e4ecee',
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ fontSize: 10 }}>
                      <strong>{index + 1}.</strong> {stopName}
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button type="button" className="row-arrow" onClick={() => moveStop(index, -1)} aria-label="Move stop up">
                        <ArrowUp size={12} />
                      </button>
                      <button type="button" className="row-arrow" onClick={() => moveStop(index, 1)} aria-label="Move stop down">
                        <ArrowDown size={12} />
                      </button>
                      <button type="button" className="row-arrow" onClick={() => removeStop(index)} aria-label="Remove stop">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="form-field form-field-wide">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span>Route path waypoints ({form.path.length} points) — click map to append waypoint</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="button"
                  style={{ height: 26, fontSize: 9, background: '#fff', border: '1px solid #d5e2e5', color: '#244552' }}
                  onClick={rebuildPathFromStops}
                >
                  Auto-build from stops
                </button>
                <button
                  type="button"
                  className="button"
                  style={{ height: 26, fontSize: 9, background: '#fff', border: '1px solid #f0d4cf', color: '#9c3b30' }}
                  onClick={() => setForm((c) => ({ ...c, path: [] }))}
                >
                  Clear path
                </button>
              </div>
            </div>
            <MapShell
              height="185px"
              zoom={7}
              polylines={previewPolylines}
              stops={form.path.map((pt, idx) => ({ _id: `wp-${idx}`, code: `P${idx + 1}`, name: `Waypoint ${idx + 1}`, city: `${pt.lat.toFixed(3)}, ${pt.lng.toFixed(3)}`, location: pt }))}
              tag="CLICK MAP TO APPEND WAYPOINT"
              onMapClick={(coords) => setForm((c) => ({ ...c, path: [...c.path, coords] }))}
            />
          </div>

          <div className="form-field form-field-wide">
            <span>Timetable slots ({form.timetables.length})</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 6 }}>
              <input placeholder="Dep (06:00)" value={ttDraft.departureTime} onChange={(e) => setTtDraft((t) => ({ ...t, departureTime: e.target.value }))} />
              <input placeholder="Arr (09:30)" value={ttDraft.arrivalTime} onChange={(e) => setTtDraft((t) => ({ ...t, arrivalTime: e.target.value }))} />
              <select value={ttDraft.busType} onChange={(e) => setTtDraft((t) => ({ ...t, busType: e.target.value }))}>
                {BUS_TYPES.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
              <input placeholder="Note (indicative)" value={ttDraft.note} onChange={(e) => setTtDraft((t) => ({ ...t, note: e.target.value }))} />
              <button type="button" className="button button-primary" onClick={addTimetableEntry}>
                Add slot
              </button>
            </div>
            {form.timetables.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {form.timetables.map((slot, idx) => (
                  <span
                    key={`${slot.departureTime}-${idx}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 8px',
                      borderRadius: 6,
                      background: '#fff',
                      border: '1px solid #e1eaec',
                      fontSize: 9,
                    }}
                  >
                    <strong>{slot.departureTime}</strong> {slot.arrivalTime ? `→ ${slot.arrivalTime}` : ''} · {slot.busType}
                    {slot.note ? ` (${slot.note})` : ''}
                    <button
                      type="button"
                      style={{ border: 0, background: 'transparent', color: '#a64d3e', padding: 0 }}
                      onClick={() => setForm((c) => ({ ...c, timetables: c.timetables.filter((_, i) => i !== idx) }))}
                      aria-label="Remove timetable slot"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingRoute ? 'Save changes (PATCH)' : 'Create route'}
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

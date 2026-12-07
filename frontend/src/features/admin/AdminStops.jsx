import { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit3, MapPin, Plus, RefreshCw, Trash2 } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import { createResource, deleteResource, fetchResource, updateResource } from '../../lib/api.js';
import {
  ACCESSIBILITY_OPTIONS,
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  DemoNoticeBanner,
  FACILITY_OPTIONS,
  parseCsvList,
  toCsvList,
  useAdminAuth,
} from './adminShared.jsx';

const emptyStopForm = {
  code: '',
  name: '',
  city: '',
  mandal: '',
  district: '',
  depotId: '',
  isHub: false,
  enquiryPhone: '',
  lat: '18.0800',
  lng: '82.6600',
  routeCodes: [],
  customRouteCodes: '',
  facilities: [],
  accessibilityFeatures: [],
};

export default function AdminStops() {
  const auth = useAdminAuth();
  const [stops, setStops] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [depots, setDepots] = useState([]);
  const [query, setQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [hubOnly, setHubOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState(null);
  const [form, setForm] = useState(emptyStopForm);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [stopsRes, routesRes, depotsRes] = await Promise.allSettled([
        fetchResource('stops', {}, auth.token),
        fetchResource('routes', {}, auth.token),
        fetchResource('depots', {}, auth.token),
      ]);
      if (stopsRes.status === 'fulfilled') setStops(stopsRes.value?.data ?? []);
      if (routesRes.status === 'fulfilled') setRoutes(routesRes.value?.data ?? []);
      if (depotsRes.status === 'fulfilled') setDepots(depotsRes.value?.data ?? []);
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
  const cities = useMemo(
    () => [...new Set(stops.map((s) => s.city).filter(Boolean))].sort(),
    [stops],
  );

  const filteredStops = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stops.filter((stop) => {
      if (cityFilter !== 'all' && stop.city !== cityFilter) return false;
      if (hubOnly && !stop.isHub) return false;
      if (!q) return true;
      return [stop.code, stop.name, stop.city, stop.mandal, stop.district, ...(stop.routeCodes ?? [])]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [stops, query, cityFilter, hubOnly]);

  function openCreate() {
    setEditingStop(null);
    setForm(emptyStopForm);
    setModalOpen(true);
  }

  function openEdit(stop) {
    const knownCodes = new Set(routes.map((r) => r.code));
    const currentCodes = Array.isArray(stop.routeCodes) ? stop.routeCodes : [];
    setEditingStop(stop);
    setForm({
      code: stop.code ?? '',
      name: stop.name ?? '',
      city: stop.city ?? '',
      mandal: stop.mandal ?? '',
      district: stop.district ?? '',
      depotId: stop.depotId ?? '',
      isHub: Boolean(stop.isHub),
      enquiryPhone: stop.enquiryPhone ?? '',
      lat: stop.location?.lat !== undefined ? String(stop.location.lat) : '',
      lng: stop.location?.lng !== undefined ? String(stop.location.lng) : '',
      routeCodes: currentCodes.filter((code) => knownCodes.has(code)),
      customRouteCodes: toCsvList(currentCodes.filter((code) => !knownCodes.has(code))),
      facilities: Array.isArray(stop.facilities) ? stop.facilities : [],
      accessibilityFeatures: Array.isArray(stop.accessibilityFeatures) ? stop.accessibilityFeatures : [],
    });
    setModalOpen(true);
  }

  function toggleArrayField(field, value) {
    setForm((curr) => ({
      ...curr,
      [field]: curr[field].includes(value)
        ? curr[field].filter((item) => item !== value)
        : [...curr[field], value],
    }));
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin before saving stops.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const mergedRouteCodes = [...new Set([...form.routeCodes, ...parseCsvList(form.customRouteCodes)])];
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        city: form.city.trim(),
        mandal: form.mandal.trim(),
        district: form.district.trim(),
        depotId: form.depotId || null,
        isHub: Boolean(form.isHub),
        enquiryPhone: form.enquiryPhone.trim(),
        location: { lat: Number(form.lat), lng: Number(form.lng) },
        routeCodes: mergedRouteCodes,
        facilities: form.facilities,
        accessibilityFeatures: form.accessibilityFeatures,
      };
      if (editingStop) {
        await updateResource('stops', editingStop._id, payload, auth.token);
        setNotice(`Updated stop ${payload.name} (${payload.code}).`);
      } else {
        await createResource('stops', payload, auth.token);
        setNotice(`Created stop ${payload.name} (${payload.code}).`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(stop) {
    if (!auth.token) {
      setError('Sign in as Admin to delete stops.');
      return;
    }
    if (!window.confirm(`Delete stop ${stop.name} (${stop.code})?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('stops', stop._id, auth.token);
      setNotice(`Deleted stop ${stop.name}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  const pickerFocus = useMemo(() => {
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }, [form.lat, form.lng]);

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Bus Stops &amp; Station Hubs</h1>
          <p>Edit stop codes, route links, mandal/district metadata, passenger facilities, and map coordinates.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add stop
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, alignItems: 'end' }}>
          <label className="form-field">
            Search stops
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Code, name, city, mandal, route..." />
          </label>
          <label className="form-field">
            City
            <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
              <option value="all">All cities</option>
              {cities.map((city) => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 11, fontWeight: 600, color: '#39525e', paddingBottom: 8 }}>
            <input type="checkbox" checked={hubOnly} onChange={(e) => setHubOnly(e.target.checked)} />
            Major hubs only
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Stops Directory ({filteredStops.length})</h2>
            <p>Includes ASR / Paderu mandal stops and statewide hubs</p>
          </div>
        </div>

        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Stop Name</th>
                <th>City / Mandal / District</th>
                <th>Depot</th>
                <th>Linked Routes</th>
                <th>Facilities</th>
                <th>Coords</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredStops.map((stop) => {
                const depot = depotById.get(stop.depotId);
                return (
                  <tr key={stop._id}>
                    <td>
                      <strong>{stop.code}</strong>
                      {stop.isHub && (
                        <div style={{ marginTop: 3 }}>
                          <span className="status-pill on-time"><i />Hub</span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="service-name">
                        <span className="service-icon"><MapPin size={14} /></span>
                        <strong>{stop.name}</strong>
                      </div>
                    </td>
                    <td>
                      {stop.city}
                      {stop.mandal ? ` · ${stop.mandal}` : ''}
                      {stop.district ? ` (${stop.district})` : ''}
                    </td>
                    <td>{depot ? depot.name : stop.depotId || '—'}</td>
                    <td style={{ maxWidth: 200, whiteSpace: 'normal' }}>
                      {stop.routeCodes?.length ? stop.routeCodes.join(', ') : 'None'}
                    </td>
                    <td style={{ maxWidth: 180, whiteSpace: 'normal' }}>
                      {stop.facilities?.length ? stop.facilities.join(', ') : '—'}
                    </td>
                    <td className="bus-code">
                      {Number.isFinite(stop.location?.lat) ? `${stop.location.lat.toFixed(3)}, ${stop.location.lng.toFixed(3)}` : '—'}
                    </td>
                    <td className="module-actions">
                      <button type="button" className="row-arrow" aria-label={`Edit ${stop.name}`} onClick={() => openEdit(stop)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="row-arrow" aria-label={`Delete ${stop.name}`} onClick={() => void handleDelete(stop)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredStops.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>
                    No stops match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={modalOpen}
        title={editingStop ? `Edit Stop · ${editingStop.name}` : 'Create Bus Stop'}
        subtitle="Click on the map to pick coordinates and link routes, depot, and facilities."
        onClose={() => setModalOpen(false)}
        width={780}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Stop code *
            <input required value={form.code} onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))} placeholder="e.g. PDR-CBS" />
          </label>
          <label className="form-field">
            Stop name *
            <input required value={form.name} onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))} placeholder="e.g. Paderu Bus Station" />
          </label>
          <label className="form-field">
            City / Town *
            <input required value={form.city} onChange={(e) => setForm((c) => ({ ...c, city: e.target.value }))} placeholder="e.g. Paderu" />
          </label>
          <label className="form-field">
            Mandal
            <input value={form.mandal} onChange={(e) => setForm((c) => ({ ...c, mandal: e.target.value }))} placeholder="e.g. Paderu" />
          </label>
          <label className="form-field">
            District
            <input value={form.district} onChange={(e) => setForm((c) => ({ ...c, district: e.target.value }))} placeholder="e.g. Alluri Sitharama Raju" />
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
            Enquiry phone
            <input value={form.enquiryPhone} onChange={(e) => setForm((c) => ({ ...c, enquiryPhone: e.target.value }))} placeholder="e.g. 9491016325" />
          </label>
          <div className="form-field" style={{ justifyContent: 'center' }}>
            <span>Hub classification</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
              <input type="checkbox" checked={form.isHub} onChange={(e) => setForm((c) => ({ ...c, isHub: e.target.checked }))} style={{ width: 'auto', minHeight: 'auto' }} />
              Transfer / major bus station hub
            </label>
          </div>
          <label className="form-field">
            Latitude *
            <input type="number" step="any" required value={form.lat} onChange={(e) => setForm((c) => ({ ...c, lat: e.target.value }))} />
          </label>
          <label className="form-field">
            Longitude *
            <input type="number" step="any" required value={form.lng} onChange={(e) => setForm((c) => ({ ...c, lng: e.target.value }))} />
          </label>

          <div className="form-field form-field-wide">
            <span>Coordinate picker (click map to update latitude/longitude)</span>
            <MapShell
              height="185px"
              zoom={9}
              focusLocation={pickerFocus}
              stops={pickerFocus ? [{ _id: 'picked-stop', code: form.code || 'STOP', name: form.name || 'Selected stop', city: form.city || '', location: pickerFocus, isHub: form.isHub }] : []}
              tag="CLICK MAP TO PICK COORDINATES"
              onMapClick={(coords) => setForm((c) => ({ ...c, lat: String(coords.lat), lng: String(coords.lng) }))}
            />
          </div>

          <div className="form-field form-field-wide">
            <span>Linked route codes</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 110, overflowY: 'auto', padding: 6, background: '#fff', border: '1px solid #e1eaec', borderRadius: 6 }}>
              {routes.map((route) => {
                const checked = form.routeCodes.includes(route.code);
                return (
                  <label
                    key={route._id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3px 7px',
                      borderRadius: 5,
                      border: `1px solid ${checked ? '#0d9584' : '#dce5e8'}`,
                      background: checked ? '#eaf7f4' : '#f9fbfb',
                      fontSize: 9,
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleArrayField('routeCodes', route.code)} style={{ width: 'auto', minHeight: 'auto' }} />
                    {route.code}
                  </label>
                );
              })}
            </div>
            <input
              value={form.customRouteCodes}
              onChange={(e) => setForm((c) => ({ ...c, customRouteCodes: e.target.value }))}
              placeholder="Additional route codes (comma-separated)"
            />
          </div>

          <div className="form-field form-field-wide">
            <span>Facilities</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {FACILITY_OPTIONS.map((fac) => {
                const checked = form.facilities.includes(fac);
                return (
                  <label
                    key={fac}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: `1px solid ${checked ? '#0d9584' : '#dce5e8'}`,
                      background: checked ? '#eaf7f4' : '#fff',
                      fontSize: 9,
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleArrayField('facilities', fac)} style={{ width: 'auto', minHeight: 'auto' }} />
                    {fac}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="form-field form-field-wide">
            <span>Accessibility features</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {ACCESSIBILITY_OPTIONS.map((acc) => {
                const checked = form.accessibilityFeatures.includes(acc);
                return (
                  <label
                    key={acc}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: `1px solid ${checked ? '#0d9584' : '#dce5e8'}`,
                      background: checked ? '#eaf7f4' : '#fff',
                      fontSize: 9,
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleArrayField('accessibilityFeatures', acc)} style={{ width: 'auto', minHeight: 'auto' }} />
                    {acc}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingStop ? 'Save changes (PATCH)' : 'Create stop'}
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

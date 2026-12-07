import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Edit3, Mail, Phone, Plus, RefreshCw, Trash2 } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import { createResource, deleteResource, fetchResource, updateResource } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  DemoNoticeBanner,
  parseCsvList,
  toCsvList,
  useAdminAuth,
} from './adminShared.jsx';

const emptyDepotForm = {
  code: '',
  name: '',
  district: '',
  region: '',
  phone: '',
  enquiryPhones: '',
  email: '',
  address: '',
  lat: '18.0800',
  lng: '82.6600',
  active: true,
};

export default function AdminDepots() {
  const auth = useAdminAuth();
  const [depots, setDepots] = useState([]);
  const [query, setQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDepot, setEditingDepot] = useState(null);
  const [form, setForm] = useState(emptyDepotForm);

  const loadDepots = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchResource('depots', {}, auth.token);
      setDepots(res?.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadDepots();
  }, [loadDepots]);

  const districts = useMemo(
    () => [...new Set(depots.map((d) => d.district).filter(Boolean))].sort(),
    [depots],
  );

  const filteredDepots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return depots.filter((depot) => {
      if (districtFilter !== 'all' && depot.district !== districtFilter) return false;
      if (!q) return true;
      return [depot.code, depot.name, depot.district, depot.region, depot.email]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [depots, query, districtFilter]);

  function openCreate() {
    setEditingDepot(null);
    setForm(emptyDepotForm);
    setModalOpen(true);
  }

  function openEdit(depot) {
    setEditingDepot(depot);
    setForm({
      code: depot.code ?? '',
      name: depot.name ?? '',
      district: depot.district ?? '',
      region: depot.region ?? '',
      phone: depot.phone ?? '',
      enquiryPhones: toCsvList(depot.enquiryPhones),
      email: depot.email ?? '',
      address: depot.address ?? '',
      lat: depot.location?.lat !== undefined ? String(depot.location.lat) : '',
      lng: depot.location?.lng !== undefined ? String(depot.location.lng) : '',
      active: depot.active !== false,
    });
    setModalOpen(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin to create or edit depots.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const latNum = Number(form.lat);
      const lngNum = Number(form.lng);
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        district: form.district.trim(),
        region: form.region.trim(),
        phone: form.phone.trim(),
        enquiryPhones: parseCsvList(form.enquiryPhones),
        email: form.email.trim(),
        address: form.address.trim(),
        active: Boolean(form.active),
        ...(Number.isFinite(latNum) && Number.isFinite(lngNum) && form.lat !== '' && form.lng !== ''
          ? { location: { lat: latNum, lng: lngNum } }
          : {}),
      };
      if (editingDepot) {
        await updateResource('depots', editingDepot._id, payload, auth.token);
        setNotice(`Updated depot ${payload.name} (${payload.code}).`);
      } else {
        await createResource('depots', payload, auth.token);
        setNotice(`Created depot ${payload.name} (${payload.code}).`);
      }
      setModalOpen(false);
      await loadDepots();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(depot) {
    if (!auth.token) {
      setError('Sign in as Admin to delete depots.');
      return;
    }
    if (!window.confirm(`Delete depot ${depot.name} (${depot.code})?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('depots', depot._id, auth.token);
      setNotice(`Deleted depot ${depot.name}.`);
      await loadDepots();
    } catch (err) {
      setError(err.message);
    }
  }

  const mapStops = useMemo(
    () =>
      filteredDepots
        .filter((d) => Number.isFinite(d.location?.lat) && Number.isFinite(d.location?.lng))
        .map((d) => ({
          _id: d._id,
          code: d.code,
          name: d.name,
          city: d.district,
          mandal: d.region,
          isHub: true,
          location: d.location,
          routeCodes: [d.phone || d.code],
        })),
    [filteredDepots],
  );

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
          <h1>Depots &amp; Enquiry Directory</h1>
          <p>Manage APSRTC depots (including Paderu ASR District depot), contact numbers, addresses, and coordinates.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadDepots()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add depot
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search depots
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Code, depot name, district, email..." />
          </label>
          <label className="form-field">
            District
            <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
              <option value="all">All districts</option>
              {districts.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {mapStops.length > 0 && (
        <section className="panel" style={{ marginBottom: 14 }}>
          <div className="panel-heading" style={{ marginBottom: 10 }}>
            <div>
              <h2>Depot Locations</h2>
              <p>Click a marker to open edit details</p>
            </div>
          </div>
          <MapShell
            stops={mapStops}
            height="240px"
            zoom={7}
            tag="DEPOT LOCATIONS · REFERENCE DATA"
            onSelectStop={(stop) => {
              const found = depots.find((d) => d._id === stop._id);
              if (found) openEdit(found);
            }}
          />
        </section>
      )}

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Depots ({filteredDepots.length})</h2>
            <p>Publicly documented depot contacts and operational hubs</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Depot Name</th>
                <th>District / Region</th>
                <th>Contacts</th>
                <th>Address</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredDepots.map((depot) => (
                <tr key={depot._id}>
                  <td><strong>{depot.code}</strong></td>
                  <td>
                    <div className="service-name">
                      <span className="service-icon"><Building2 size={14} /></span>
                      <strong>{depot.name}</strong>
                    </div>
                  </td>
                  <td>{depot.district}{depot.region ? ` · ${depot.region}` : ''}</td>
                  <td>
                    <div style={{ display: 'grid', gap: 2 }}>
                      {depot.phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={11} /> DM: {depot.phone}</span>}
                      {depot.enquiryPhones?.length > 0 && <span>Enquiry: {depot.enquiryPhones.join(', ')}</span>}
                      {depot.email && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Mail size={11} /> {depot.email}</span>}
                    </div>
                  </td>
                  <td style={{ maxWidth: 220, whiteSpace: 'normal' }}>{depot.address || '—'}</td>
                  <td><AdminStatusPill status={depot.active === false ? 'offline' : 'active'} /></td>
                  <td className="module-actions">
                    <button type="button" className="row-arrow" aria-label={`Edit ${depot.name}`} onClick={() => openEdit(depot)}>
                      <Edit3 size={14} />
                    </button>
                    <button type="button" className="row-arrow" aria-label={`Delete ${depot.name}`} onClick={() => void handleDelete(depot)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {!filteredDepots.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20 }}>
                    No depots found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={modalOpen}
        title={editingDepot ? `Edit Depot · ${editingDepot.name}` : 'Add Depot'}
        subtitle="Click on the mini map to set depot coordinates."
        onClose={() => setModalOpen(false)}
        width={720}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Depot code *
            <input required value={form.code} onChange={(e) => setForm((c) => ({ ...c, code: e.target.value }))} placeholder="e.g. PDR" />
          </label>
          <label className="form-field">
            Depot name *
            <input required value={form.name} onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))} placeholder="e.g. Paderu Depot" />
          </label>
          <label className="form-field">
            District *
            <input required value={form.district} onChange={(e) => setForm((c) => ({ ...c, district: e.target.value }))} placeholder="e.g. Alluri Sitharama Raju" />
          </label>
          <label className="form-field">
            Region
            <input value={form.region} onChange={(e) => setForm((c) => ({ ...c, region: e.target.value }))} placeholder="e.g. Visakhapatnam Zone" />
          </label>
          <label className="form-field">
            Depot manager phone
            <input value={form.phone} onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))} placeholder="e.g. 9440628092" />
          </label>
          <label className="form-field">
            Enquiry phones (comma-separated)
            <input value={form.enquiryPhones} onChange={(e) => setForm((c) => ({ ...c, enquiryPhones: e.target.value }))} placeholder="e.g. 9491016325, 8332085505" />
          </label>
          <label className="form-field">
            Official email
            <input type="email" value={form.email} onChange={(e) => setForm((c) => ({ ...c, email: e.target.value }))} placeholder="e.g. dmpdr@apsrtc.ap.gov.in" />
          </label>
          <label className="form-field" style={{ justifyContent: 'center' }}>
            <span>Active depot</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm((c) => ({ ...c, active: e.target.checked }))}
                style={{ width: 'auto', minHeight: 'auto' }}
              />
              Operational
            </label>
          </label>
          <label className="form-field form-field-wide">
            Address
            <input value={form.address} onChange={(e) => setForm((c) => ({ ...c, address: e.target.value }))} placeholder="Street / landmark / district" />
          </label>
          <label className="form-field">
            Latitude
            <input type="number" step="any" value={form.lat} onChange={(e) => setForm((c) => ({ ...c, lat: e.target.value }))} placeholder="18.08" />
          </label>
          <label className="form-field">
            Longitude
            <input type="number" step="any" value={form.lng} onChange={(e) => setForm((c) => ({ ...c, lng: e.target.value }))} placeholder="82.66" />
          </label>

          <div className="form-field form-field-wide">
            <span>Pick coordinates on map (click anywhere)</span>
            <MapShell
              height="190px"
              zoom={9}
              focusLocation={pickerFocus}
              stops={pickerFocus ? [{ _id: 'picked', code: form.code || 'NEW', name: form.name || 'Depot pin', city: form.district || '', location: pickerFocus, isHub: true }] : []}
              tag="CLICK MAP TO PICK LAT/LNG"
              onMapClick={(coords) => setForm((c) => ({ ...c, lat: String(coords.lat), lng: String(coords.lng) }))}
            />
          </div>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingDepot ? 'Save changes (PATCH)' : 'Create depot'}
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

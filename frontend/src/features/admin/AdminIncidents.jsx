import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Megaphone, Plus, RefreshCw, Send, ShieldAlert, Siren } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import {
  broadcastNotification,
  createResource,
  fetchNotifications,
  fetchResource,
  fetchSosAlerts,
  updateResource,
  updateSosAlert,
} from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  DemoNoticeBanner,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  INCIDENT_TYPES,
  NOTIFICATION_ROLES,
  NOTIFICATION_TYPES,
  SOS_STATUSES,
  SosBanner,
  formatDateTime,
  titleCase,
  useAdminAuth,
} from './adminShared.jsx';

export default function AdminIncidents() {
  const auth = useAdminAuth();
  const [tab, setTab] = useState('sos');
  const [sosAlerts, setSosAlerts] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Modal state for SOS or Incident resolution
  const [editingSos, setEditingSos] = useState(null);
  const [sosForm, setSosForm] = useState({ status: 'acknowledged', resolutionNotes: '' });
  const [editingIncident, setEditingIncident] = useState(null);
  const [incidentResolveForm, setIncidentResolveForm] = useState({ status: 'monitoring', resolutionNotes: '' });
  const [createIncidentOpen, setCreateIncidentOpen] = useState(false);
  const [newIncident, setNewIncident] = useState({ type: 'delay', severity: 'medium', routeCode: '', busId: '', description: '' });

  // Broadcast form state
  const [broadcast, setBroadcast] = useState({
    recipientRole: 'all',
    type: 'advisory',
    title: '',
    message: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [routesRes, busesRes] = await Promise.allSettled([
        fetchResource('routes', {}, auth.token),
        fetchResource('buses', {}, auth.token),
      ]);
      if (routesRes.status === 'fulfilled') setRoutes(routesRes.value?.data ?? []);
      if (busesRes.status === 'fulfilled') setBuses(busesRes.value?.data ?? []);

      if (auth.token) {
        const [sosRes, incRes, notifRes] = await Promise.allSettled([
          fetchSosAlerts({}, auth.token),
          fetchResource('incidents', {}, auth.token),
          fetchNotifications(auth.token),
        ]);
        if (sosRes.status === 'fulfilled') setSosAlerts(sosRes.value?.data ?? []);
        if (incRes.status === 'fulfilled') setIncidents(incRes.value?.data ?? []);
        if (notifRes.status === 'fulfilled') setNotifications(notifRes.value?.data ?? []);
      } else {
        setSosAlerts([]);
        setIncidents([]);
        setNotifications([]);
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
    if (!auth.token) return undefined;
    const socket = getDemoSocket('admin');
    const onRefresh = () => void loadAll();
    socket.on('sos:alert', onRefresh);
    socket.on('demo:data-updated', onRefresh);
    socket.on('notification:new', onRefresh);
    socket.connect();
    return () => {
      socket.off('sos:alert', onRefresh);
      socket.off('demo:data-updated', onRefresh);
      socket.off('notification:new', onRefresh);
      socket.disconnect();
    };
  }, [auth.token, loadAll]);

  const filteredIncidents = useMemo(
    () =>
      incidents.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
        return true;
      }),
    [incidents, statusFilter, severityFilter],
  );

  const sosMapStops = useMemo(
    () =>
      sosAlerts
        .filter((s) => Number.isFinite(s.location?.lat) && Number.isFinite(s.location?.lng))
        .map((s) => ({
          _id: s._id,
          code: s.reference,
          name: `SOS (${titleCase(s.reporterRole)}) · ${s.status}`,
          city: s.routeCode || s.message.slice(0, 32),
          isHub: s.status === 'active',
          location: s.location,
        })),
    [sosAlerts],
  );

  function openSosModal(alert) {
    setEditingSos(alert);
    setSosForm({ status: alert.status === 'active' ? 'acknowledged' : alert.status, resolutionNotes: alert.resolutionNotes ?? '' });
  }

  async function saveSosUpdate(event) {
    event.preventDefault();
    if (!auth.token || !editingSos) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateSosAlert(editingSos._id, sosForm, auth.token);
      setNotice(`SOS alert ${editingSos.reference} updated to ${titleCase(sosForm.status)}.`);
      setEditingSos(null);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function openIncidentModal(item) {
    setEditingIncident(item);
    setIncidentResolveForm({ status: item.status ?? 'monitoring', resolutionNotes: item.resolutionNotes ?? '' });
  }

  async function saveIncidentUpdate(event) {
    event.preventDefault();
    if (!auth.token || !editingIncident) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateResource('incidents', editingIncident._id, incidentResolveForm, auth.token);
      setNotice(`Incident ${editingIncident.reference} updated.`);
      setEditingIncident(null);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateIncident(event) {
    event.preventDefault();
    if (!auth.token) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await createResource('incidents', newIncident, auth.token);
      setNotice('Operational incident logged.');
      setCreateIncidentOpen(false);
      setNewIncident({ type: 'delay', severity: 'medium', routeCode: '', busId: '', description: '' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleBroadcast(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin to send broadcast notifications.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await broadcastNotification(broadcast, auth.token);
      setNotice(`Broadcast advisory sent to ${broadcast.recipientRole} recipients.`);
      setBroadcast((c) => ({ ...c, title: '', message: '' }));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const activeSosCount = sosAlerts.filter((s) => s.status !== 'resolved').length;
  const openIncidentsCount = incidents.filter((i) => i.status !== 'closed').length;

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Incidents, SOS &amp; Advisories</h1>
          <p>Respond to live passenger/crew SOS alerts, resolve operational incidents, and broadcast service advisories.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={() => setCreateIncidentOpen(true)}>
            <Plus size={15} /> Log incident
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <SosBanner alerts={sosAlerts} onAction={() => setTab('sos')} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`button ${tab === 'sos' ? 'button-primary' : ''}`}
          style={tab === 'sos' ? undefined : { background: '#fff', border: '1px solid #dfe7ea', color: '#2a4552' }}
          onClick={() => setTab('sos')}
        >
          <Siren size={14} /> SOS Alerts ({activeSosCount} open)
        </button>
        <button
          type="button"
          className={`button ${tab === 'incidents' ? 'button-primary' : ''}`}
          style={tab === 'incidents' ? undefined : { background: '#fff', border: '1px solid #dfe7ea', color: '#2a4552' }}
          onClick={() => setTab('incidents')}
        >
          <ShieldAlert size={14} /> Operational Incidents ({openIncidentsCount} open)
        </button>
        <button
          type="button"
          className={`button ${tab === 'broadcast' ? 'button-primary' : ''}`}
          style={tab === 'broadcast' ? undefined : { background: '#fff', border: '1px solid #dfe7ea', color: '#2a4552' }}
          onClick={() => setTab('broadcast')}
        >
          <Megaphone size={14} /> Broadcast Advisories
        </button>
      </div>

      {tab === 'sos' && (
        <>
          {sosMapStops.length > 0 && (
            <section className="panel" style={{ marginBottom: 14 }}>
              <div className="panel-heading" style={{ marginBottom: 10 }}>
                <div>
                  <h2>SOS Alert Locations</h2>
                  <p>Demonstration coordinates from passenger or crew SOS triggers</p>
                </div>
              </div>
              <MapShell
                stops={sosMapStops}
                height="230px"
                zoom={7}
                tag="SOS DEMO LOCATIONS"
                onSelectStop={(stop) => {
                  const found = sosAlerts.find((a) => a._id === stop._id);
                  if (found) openSosModal(found);
                }}
              />
            </section>
          )}

          <section className="panel">
            <div className="panel-heading" style={{ marginBottom: 10 }}>
              <div>
                <h2>SOS Emergency Queue ({sosAlerts.length})</h2>
                <p>Acknowledge, dispatch support, and record resolution notes.</p>
              </div>
            </div>
            <div className="module-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Reporter</th>
                    <th>Route / Bus</th>
                    <th>Message</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sosAlerts.map((alert) => (
                    <tr key={alert._id}>
                      <td><strong>{alert.reference}</strong></td>
                      <td>
                        <strong>{titleCase(alert.reporterRole)}</strong>
                        <div style={{ fontSize: 8, color: '#829197' }}>{alert.reporterName || alert.reporterId}</div>
                      </td>
                      <td>{alert.routeCode || '—'} {alert.busId ? `· ${alert.busId}` : ''}</td>
                      <td style={{ maxWidth: 250, whiteSpace: 'normal' }}>{alert.message}</td>
                      <td><AdminStatusPill status={alert.severity} /></td>
                      <td><AdminStatusPill status={alert.status} /></td>
                      <td>{formatDateTime(alert.createdAt)}</td>
                      <td className="module-actions">
                        <button type="button" className="button button-primary" style={{ height: 26, fontSize: 9, padding: '0 8px' }} onClick={() => openSosModal(alert)}>
                          Manage SOS
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!sosAlerts.length && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>
                        {auth.token ? 'No SOS alerts recorded.' : 'Sign in as Admin above to monitor SOS alerts.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'incidents' && (
        <>
          <section className="panel" style={{ marginBottom: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              <label className="form-field">
                Status
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  {INCIDENT_STATUSES.map((s) => (
                    <option key={s} value={s}>{titleCase(s)}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Severity
                <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
                  <option value="all">All severities</option>
                  {INCIDENT_SEVERITIES.map((sev) => (
                    <option key={sev} value={sev}>{titleCase(sev)}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading" style={{ marginBottom: 10 }}>
              <div>
                <h2>Operational Incidents ({filteredIncidents.length})</h2>
                <p>Breakdowns, ghat traffic delays, and safety reports from crew or operations.</p>
              </div>
            </div>
            <div className="module-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Type &amp; Route</th>
                    <th>Severity</th>
                    <th>Description</th>
                    <th>Status</th>
                    <th>Resolution Notes</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIncidents.map((item) => (
                    <tr key={item._id}>
                      <td><strong>{item.reference}</strong></td>
                      <td>
                        <strong>{titleCase(item.type)}</strong>
                        <div style={{ fontSize: 8, color: '#829197' }}>{item.routeCode || 'General'}</div>
                      </td>
                      <td><AdminStatusPill status={item.severity} /></td>
                      <td style={{ maxWidth: 250, whiteSpace: 'normal' }}>{item.description}</td>
                      <td><AdminStatusPill status={item.status} /></td>
                      <td style={{ maxWidth: 200, whiteSpace: 'normal' }}>{item.resolutionNotes || '—'}</td>
                      <td className="module-actions">
                        <button type="button" className="button button-primary" style={{ height: 26, fontSize: 9, padding: '0 8px' }} onClick={() => openIncidentModal(item)}>
                          Update / Resolve
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!filteredIncidents.length && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 20 }}>
                        {auth.token ? 'No incidents match your filters.' : 'Sign in as Admin above to manage incidents.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'broadcast' && (
        <div className="reservation-layout">
          <section className="panel reservation-form-panel">
            <div className="panel-heading" style={{ marginBottom: 10 }}>
              <div>
                <h2>Send Broadcast Advisory</h2>
                <p>Delivered to targeted portal notification drawers and connected Socket.IO clients.</p>
              </div>
            </div>
            <form onSubmit={handleBroadcast}>
              <label className="form-field">
                Target audience
                <select value={broadcast.recipientRole} onChange={(e) => setBroadcast((c) => ({ ...c, recipientRole: e.target.value }))}>
                  {NOTIFICATION_ROLES.map((role) => (
                    <option key={role} value={role}>{titleCase(role)}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Advisory type
                <select value={broadcast.type} onChange={(e) => setBroadcast((c) => ({ ...c, type: e.target.value }))}>
                  {NOTIFICATION_TYPES.map((t) => (
                    <option key={t} value={t}>{titleCase(t)}</option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Title *
                <input required maxLength={160} value={broadcast.title} onChange={(e) => setBroadcast((c) => ({ ...c, title: e.target.value }))} placeholder="e.g. Paderu Ghat Fog Advisory" />
              </label>
              <label className="form-field">
                Message *
                <textarea required rows={4} maxLength={1000} value={broadcast.message} onChange={(e) => setBroadcast((c) => ({ ...c, message: e.target.value }))} placeholder="Enter passenger/crew guidance or service alert..." />
              </label>
              <button type="submit" className="button button-primary reservation-submit" disabled={saving}>
                <Send size={14} /> {saving ? 'Sending…' : 'Broadcast notification'}
              </button>
            </form>
          </section>

          <section className="panel reservation-history">
            <div className="panel-heading" style={{ marginBottom: 10 }}>
              <div>
                <h2>Recent Notifications ({notifications.length})</h2>
                <p>Latest system and admin advisories</p>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, maxHeight: 400, overflowY: 'auto' }}>
              {notifications.map((item) => (
                <div key={item._id} className="reservation-record" style={{ margin: 0 }}>
                  <div className="reservation-record-top">
                    <strong style={{ fontSize: 10, color: '#213d49', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <BellRing size={13} color="#0d9584" /> {item.title}
                    </strong>
                    <AdminStatusPill status={item.type} />
                  </div>
                  <span>Target: {titleCase(item.recipientRole)} · {formatDateTime(item.createdAt)}</span>
                  <small>{item.message}</small>
                </div>
              ))}
              {!notifications.length && (
                <p style={{ fontSize: 10, color: '#7e8f96' }}>No notifications yet.</p>
              )}
            </div>
          </section>
        </div>
      )}

      <AdminModal
        open={Boolean(editingSos)}
        title={editingSos ? `Manage SOS · ${editingSos.reference}` : ''}
        subtitle={editingSos ? `Reported by ${titleCase(editingSos.reporterRole)} · ${formatDateTime(editingSos.createdAt)}` : ''}
        onClose={() => setEditingSos(null)}
      >
        {editingSos && (
          <form onSubmit={saveSosUpdate} style={{ display: 'grid', gap: 12 }}>
            <div style={{ padding: 11, borderRadius: 8, background: '#fff4f2', border: '1px solid #f4cbc5', fontSize: 11, color: '#7f241c' }}>
              <strong>Emergency Message:</strong> {editingSos.message}
            </div>
            <label className="form-field">
              SOS Status
              <select value={sosForm.status} onChange={(e) => setSosForm((c) => ({ ...c, status: e.target.value }))}>
                {SOS_STATUSES.map((s) => (
                  <option key={s} value={s}>{titleCase(s)}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Admin dispatch / resolution notes
              <textarea rows={4} maxLength={1000} value={sosForm.resolutionNotes} onChange={(e) => setSosForm((c) => ({ ...c, resolutionNotes: e.target.value }))} placeholder="Document depot contact, dispatch actions, or resolution outcome..." />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="button button-primary" disabled={saving}>
                {saving ? 'Updating…' : 'Update SOS (PATCH)'}
              </button>
              <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setEditingSos(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </AdminModal>

      <AdminModal
        open={Boolean(editingIncident)}
        title={editingIncident ? `Resolve Incident · ${editingIncident.reference}` : ''}
        subtitle={editingIncident ? `${titleCase(editingIncident.type)} · Severity: ${titleCase(editingIncident.severity)}` : ''}
        onClose={() => setEditingIncident(null)}
      >
        {editingIncident && (
          <form onSubmit={saveIncidentUpdate} style={{ display: 'grid', gap: 12 }}>
            <div style={{ padding: 10, borderRadius: 8, background: '#f8fafb', border: '1px solid #e6eef0', fontSize: 11 }}>
              {editingIncident.description}
            </div>
            <label className="form-field">
              Incident status
              <select value={incidentResolveForm.status} onChange={(e) => setIncidentResolveForm((c) => ({ ...c, status: e.target.value }))}>
                {INCIDENT_STATUSES.map((s) => (
                  <option key={s} value={s}>{titleCase(s)}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Resolution notes
              <textarea rows={4} maxLength={2000} value={incidentResolveForm.resolutionNotes} onChange={(e) => setIncidentResolveForm((c) => ({ ...c, resolutionNotes: e.target.value }))} placeholder="Enter corrective action or closure note..." />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save resolution (PATCH)'}
              </button>
              <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setEditingIncident(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </AdminModal>

      <AdminModal open={createIncidentOpen} title="Log Operational Incident" onClose={() => setCreateIncidentOpen(false)}>
        <form onSubmit={handleCreateIncident} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Type
            <select value={newIncident.type} onChange={(e) => setNewIncident((c) => ({ ...c, type: e.target.value }))}>
              {INCIDENT_TYPES.map((t) => (
                <option key={t} value={t}>{titleCase(t)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Severity
            <select value={newIncident.severity} onChange={(e) => setNewIncident((c) => ({ ...c, severity: e.target.value }))}>
              {INCIDENT_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>{titleCase(sev)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Route (optional)
            <select value={newIncident.routeCode} onChange={(e) => setNewIncident((c) => ({ ...c, routeCode: e.target.value }))}>
              <option value="">None</option>
              {routes.map((r) => (
                <option key={r._id} value={r.code}>{r.code} — {r.name}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Bus (optional)
            <select value={newIncident.busId} onChange={(e) => setNewIncident((c) => ({ ...c, busId: e.target.value }))}>
              <option value="">None</option>
              {buses.map((b) => (
                <option key={b._id} value={b._id}>{b.busNumber}</option>
              ))}
            </select>
          </label>
          <label className="form-field form-field-wide">
            Description *
            <textarea required rows={3} maxLength={2000} value={newIncident.description} onChange={(e) => setNewIncident((c) => ({ ...c, description: e.target.value }))} />
          </label>
          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Logging…' : 'Log incident'}
            </button>
            <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setCreateIncidentOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

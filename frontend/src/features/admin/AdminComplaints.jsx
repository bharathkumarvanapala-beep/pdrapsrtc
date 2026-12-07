import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, MessageSquare, RefreshCw } from 'lucide-react';
import { fetchResource, updateResource } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  COMPLAINT_STATUSES,
  DemoNoticeBanner,
  formatDateTime,
  titleCase,
  useAdminAuth,
} from './adminShared.jsx';

const CATEGORIES = ['service', 'staff', 'cleanliness', 'accessibility', 'safety', 'other'];

export default function AdminComplaints() {
  const auth = useAdminAuth();
  const [complaints, setComplaints] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);
  const [modalStatus, setModalStatus] = useState('reviewing');
  const [adminResponse, setAdminResponse] = useState('');

  const loadComplaints = useCallback(async () => {
    if (!auth.token) {
      setComplaints([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchResource('complaints', {}, auth.token);
      setComplaints(res?.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return complaints.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return [item.reference, item.category, item.routeCode, item.busNumber, item.serviceNumber, item.description, item.adminResponse]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [complaints, query, statusFilter, categoryFilter]);

  function openDetail(item) {
    setSelected(item);
    setModalStatus(item.status ?? 'reviewing');
    setAdminResponse(item.adminResponse ?? '');
  }

  async function handleQuickStatus(item, status) {
    if (!auth.token) return;
    setError('');
    setNotice('');
    try {
      await updateResource('complaints', item._id, { status }, auth.token);
      setNotice(`Updated complaint ${item.reference} to ${titleCase(status)}.`);
      await loadComplaints();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleModalSave(event) {
    event.preventDefault();
    if (!auth.token || !selected) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        status: modalStatus,
        ...(adminResponse.trim() ? { adminResponse: adminResponse.trim() } : {}),
      };
      await updateResource('complaints', selected._id, payload, auth.token);
      setNotice(`Saved resolution update for ${selected.reference}.`);
      setSelected(null);
      await loadComplaints();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const openCount = complaints.filter((c) => c.status !== 'resolved').length;

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Passenger Complaints &amp; Resolution</h1>
          <p>Review passenger feedback, inspect journey/attachment details, and publish official admin responses.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadComplaints()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <div className="stats-grid">
        <article className="stat-card">
          <div className="stat-top"><span>Total complaints</span></div>
          <div className="stat-value">{complaints.length}</div>
          <div className="stat-foot"><span>Demo records</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Open / Pending</span></div>
          <div className="stat-value">{openCount}</div>
          <div className="stat-foot"><span>Received or reviewing</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Resolved</span></div>
          <div className="stat-value">{complaints.length - openCount}</div>
          <div className="stat-foot"><span>With admin closure</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Safety / Accessibility</span></div>
          <div className="stat-value">{complaints.filter((c) => ['safety', 'accessibility'].includes(c.category)).length}</div>
          <div className="stat-foot"><span>Priority categories</span></div>
        </article>
      </div>

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search complaints
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Reference, route, bus, description..." />
          </label>
          <label className="form-field">
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              {COMPLAINT_STATUSES.map((s) => (
                <option key={s} value={s}>{titleCase(s)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Category
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="all">All categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{titleCase(cat)}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Complaints Queue ({filtered.length})</h2>
            <p>Update status inline or open the resolution modal to write an admin response.</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Category &amp; Route</th>
                <th>Description</th>
                <th>Status</th>
                <th>Admin Response</th>
                <th>Submitted</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item._id}>
                  <td>
                    <div className="service-name">
                      <span className="service-icon"><ClipboardList size={14} /></span>
                      <strong>{item.reference}</strong>
                    </div>
                  </td>
                  <td>
                    <strong>{titleCase(item.category)}</strong>
                    <div style={{ fontSize: 8, color: '#829197' }}>
                      {item.routeCode || 'No route'}{item.busNumber ? ` · ${item.busNumber}` : ''}
                    </div>
                  </td>
                  <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>{item.description}</td>
                  <td><AdminStatusPill status={item.status} /></td>
                  <td style={{ maxWidth: 210, whiteSpace: 'normal' }}>{item.adminResponse || 'Pending response'}</td>
                  <td>{formatDateTime(item.createdAt)}</td>
                  <td className="module-actions">
                    <select
                      aria-label={`Update status for ${item.reference}`}
                      value={item.status}
                      onChange={(e) => void handleQuickStatus(item, e.target.value)}
                    >
                      {COMPLAINT_STATUSES.map((s) => (
                        <option key={s} value={s}>{titleCase(s)}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ height: 26, fontSize: 9, padding: '0 8px' }}
                      onClick={() => openDetail(item)}
                    >
                      <MessageSquare size={12} /> Respond
                    </button>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20 }}>
                    {auth.token ? 'No complaints match your filters.' : 'Sign in as Admin above to review complaints.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={Boolean(selected)}
        title={selected ? `Complaint Resolution · ${selected.reference}` : ''}
        subtitle={selected ? `${titleCase(selected.category)} · Submitted ${formatDateTime(selected.createdAt)}` : ''}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <form onSubmit={handleModalSave} style={{ display: 'grid', gap: 12 }}>
            <div className="tracking-info-grid" style={{ margin: 0 }}>
              <div><span>Route Code</span><strong>{selected.routeCode || '—'}</strong></div>
              <div><span>Bus / Service #</span><strong>{selected.busNumber || '—'} / {selected.serviceNumber || '—'}</strong></div>
              <div><span>Journey Date</span><strong>{selected.journeyDate || '—'}</strong></div>
              <div><span>Resolved At</span><strong>{formatDateTime(selected.resolvedAt)}</strong></div>
            </div>

            <div style={{ padding: 11, borderRadius: 8, background: '#f8fafb', border: '1px solid #e6eef0', fontSize: 11, color: '#243c48' }}>
              <strong style={{ display: 'block', fontSize: 9, color: '#7b8c93', marginBottom: 4 }}>PASSENGER REPORT</strong>
              {selected.description}
            </div>

            {selected.attachmentMeta?.previewDataUrl && (
              <div>
                <strong style={{ fontSize: 10, color: '#475f68', display: 'block', marginBottom: 6 }}>
                  Attachment ({selected.attachmentMeta.name || 'image'})
                </strong>
                <img
                  src={selected.attachmentMeta.previewDataUrl}
                  alt={selected.attachmentMeta.name || 'Complaint attachment'}
                  style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 8, border: '1px solid #e2ecef' }}
                />
              </div>
            )}

            <label className="form-field">
              Status
              <select value={modalStatus} onChange={(e) => setModalStatus(e.target.value)}>
                {COMPLAINT_STATUSES.map((s) => (
                  <option key={s} value={s}>{titleCase(s)}</option>
                ))}
              </select>
            </label>

            <label className="form-field">
              Admin response note (visible to passenger)
              <textarea
                rows={4}
                maxLength={2000}
                value={adminResponse}
                onChange={(e) => setAdminResponse(e.target.value)}
                placeholder="Write resolution details, depot follow-up, or corrective action taken..."
              />
            </label>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save resolution (PATCH)'}
              </button>
              <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setSelected(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </AdminModal>
    </div>
  );
}

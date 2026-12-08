import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardList,
  LogIn,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  apiRequest,
  createComplaint,
  createDemoSession,
  fetchAuthStatus,
  fetchPassengerComplaints,
  onAuthChange,
  readActiveToken,
} from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';

const CATEGORIES = [
  { value: 'service', label: 'Service timing / delay' },
  { value: 'staff', label: 'Crew / staff behaviour' },
  { value: 'cleanliness', label: 'Cleanliness & upkeep' },
  { value: 'accessibility', label: 'Accessibility & seating' },
  { value: 'safety', label: 'Safety / driving concern' },
  { value: 'other', label: 'Other feedback' },
];

export default function PassengerComplaints() {
  const [token, setToken] = useState(() => readActiveToken('passenger'));
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [routes, setRoutes] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [filterStatus, setFilterStatus] = useState('all');

  const [form, setForm] = useState({
    category: 'service',
    routeCode: '',
    busNumber: '',
    serviceNumber: '',
    journeyDate: '',
    description: '',
  });
  const [attachment, setAttachment] = useState(null);
  const [lastReference, setLastReference] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    return onAuthChange(() => setToken(readActiveToken('passenger')));
  }, []);

  useEffect(() => {
    apiRequest('/routes')
      .then((res) => setRoutes(res.data ?? []))
      .catch(() => {});
    fetchAuthStatus()
      .then((res) => setDemoAuthEnabled(Boolean(res?.data?.demoAuthEnabled)))
      .catch(() => {});
  }, []);

  const loadComplaints = useCallback(async () => {
    if (!token) {
      setComplaints([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchPassengerComplaints(token);
      setComplaints(res?.data ?? []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = getDemoSocket('passenger');
    const refresh = () => void loadComplaints();
    socket.on('demo:data-updated', refresh);
    socket.on('notification:new', refresh);
    socket.connect();
    return () => {
      socket.off('demo:data-updated', refresh);
      socket.off('notification:new', refresh);
    };
  }, [token, loadComplaints]);

  async function handleDemoSignIn() {
    setError('');
    try {
      const session = await createDemoSession('passenger');
      setToken(session.token);
      setNotice('Signed in with demo passenger session.');
    } catch (err) {
      setError(err.message);
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      setError('Please choose a PNG, JPG, or WebP image file for complaint attachments.');
      return;
    }
    if (file.size > 140 * 1024) {
      setError('Image attachment must be 140 KB or smaller to fit the 200 KB upload limit.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl.length > 200_000) {
        setError('Encoded image exceeds 200 KB limit. Please choose a smaller image.');
        return;
      }
      setAttachment({
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        previewDataUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setLastReference('');
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        ...(attachment ? { attachmentMeta: attachment } : {}),
      };
      const res = await createComplaint(payload, token);
      const created = res?.data;
      setLastReference(created?.reference ?? '');
      setNotice(res?.notice ?? `Complaint submitted with reference ${created?.reference ?? ''}.`);
      setForm({ category: 'service', routeCode: '', busNumber: '', serviceNumber: '', journeyDate: '', description: '' });
      setAttachment(null);
      await loadComplaints();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = useMemo(
    () => (filterStatus === 'all' ? complaints : complaints.filter((item) => item.status === filterStatus)),
    [complaints, filterStatus],
  );

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />PASSENGER FEEDBACK &amp; GRIEVANCE</div>
          <h1>Complaints &amp; response tracker</h1>
          <p>Submit a service complaint with optional image evidence and track admin responses.</p>
        </div>
        {token && (
          <button type="button" className="button button-secondary" onClick={() => void loadComplaints()} disabled={loading}>
            <RefreshCw size={14} /> Refresh history
          </button>
        )}
      </div>

      <div className="demo-banner">
        <div className="demo-banner-icon"><Sparkles size={16} /></div>
        <div>
          <strong>Demonstration feedback workflow</strong>
          <span>Complaints are stored in this project’s database/demo store. For official APSRTC grievances, call 149 or use apsrtc.ap.gov.in.</span>
        </div>
      </div>

      {!token && (
        <div className="login-callout">
          <div>
            <strong>Sign in to register and view your complaints</strong>
            <span>Use your passenger account or quick demo sign-in so complaints stay tied to your profile.</span>
          </div>
          <div className="selection-card-actions">
            {demoAuthEnabled && (
              <button type="button" className="button button-primary" onClick={handleDemoSignIn}>
                <LogIn size={14} /> Demo sign in
              </button>
            )}
            <Link className={`button ${demoAuthEnabled ? 'button-secondary' : 'button-primary'}`} to="/passenger/profile">
              Sign in / Create account
            </Link>
          </div>
        </div>
      )}

      {error && <div className="inline-alert error"><span>{error}</span><button type="button" onClick={() => setError('')}>×</button></div>}
      {notice && (
        <div className="inline-alert success">
          <CheckCircle2 size={15} />
          <span>{notice} {lastReference ? <strong>Ref: {lastReference}</strong> : null}</span>
        </div>
      )}

      {token && (
        <div className="complaints-layout">
          <section className="panel complaint-form-panel">
            <div className="passenger-subhead">
              <strong><MessageSquare size={15} /> Register a complaint</strong>
              <span>All fields except category &amp; details are optional</span>
            </div>

            <form className="complaint-form" onSubmit={handleSubmit}>
              <label className="form-field">
                Category
                <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>

              <div className="auth-row">
                <label className="form-field">
                  Route code
                  <select value={form.routeCode} onChange={(e) => setForm((f) => ({ ...f, routeCode: e.target.value }))}>
                    <option value="">Select route (optional)</option>
                    {routes.map((route) => <option key={route.code} value={route.code}>{route.code} · {route.name}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  Journey date
                  <input type="date" value={form.journeyDate} onChange={(e) => setForm((f) => ({ ...f, journeyDate: e.target.value }))} />
                </label>
              </div>

              <div className="auth-row">
                <label className="form-field">
                  Bus registration / number
                  <input value={form.busNumber} onChange={(e) => setForm((f) => ({ ...f, busNumber: e.target.value }))} placeholder="e.g. AP 31 Z 4102" maxLength={40} />
                </label>
                <label className="form-field">
                  Service number (optional)
                  <input value={form.serviceNumber} onChange={(e) => setForm((f) => ({ ...f, serviceNumber: e.target.value }))} placeholder="e.g. EXP-401" maxLength={40} />
                </label>
              </div>

              <label className="form-field">
                Describe the issue
                <textarea
                  required
                  rows={4}
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Include stop name, approximate time, and details so operations can review..."
                />
              </label>

              <div className="attachment-field">
                <label className="button button-secondary attachment-picker">
                  <Paperclip size={14} /> Attach photo (optional, PNG/JPG/WebP, max 140 KB)
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileChange} hidden />
                </label>
                {attachment && (
                  <div className="attachment-preview">
                    {attachment.previewDataUrl && <img src={attachment.previewDataUrl} alt={attachment.name} />}
                    <div>
                      <strong>{attachment.name}</strong>
                      <small>{Math.round(attachment.sizeBytes / 1024)} KB</small>
                    </div>
                    <button type="button" className="row-arrow" aria-label="Remove attachment" onClick={() => setAttachment(null)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              <button type="submit" className="button button-primary" disabled={submitting}>
                <Send size={14} /> {submitting ? 'Submitting…' : 'Submit complaint'}
              </button>
            </form>
          </section>

          <section className="panel complaint-history-panel">
            <div className="passenger-subhead">
              <strong><ClipboardList size={15} /> My complaint history ({complaints.length})</strong>
              <select aria-label="Filter complaints by status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
                <option value="all">All statuses</option>
                <option value="received">Received</option>
                <option value="reviewing">Reviewing</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>

            {loading && <div className="loading-row">Loading your complaints…</div>}

            {!loading && filtered.length === 0 ? (
              <div className="empty-state">
                <ClipboardList size={20} />
                <strong>No complaints found</strong>
                <span>Submitted complaints and admin responses will appear here.</span>
              </div>
            ) : (
              <div className="complaint-list">
                {filtered.map((item) => (
                  <article className="complaint-card" key={item._id ?? item.reference}>
                    <div className="complaint-card-head">
                      <div>
                        <span className="selection-kicker">{item.reference} · {item.category?.toUpperCase()}</span>
                        <h3>{item.routeCode || 'General feedback'}{item.busNumber ? ` · ${item.busNumber}` : ''}</h3>
                      </div>
                      <span className={`status-pill ${item.status === 'resolved' ? 'on-time' : item.status === 'reviewing' ? 'monitoring' : 'delayed'}`}>
                        <i />{item.status}
                      </span>
                    </div>

                    <p>{item.description}</p>

                    <div className="complaint-meta">
                      {item.journeyDate && <span>Journey date: {item.journeyDate}</span>}
                      {item.serviceNumber && <span>Service: {item.serviceNumber}</span>}
                      {item.createdAt && <span>Submitted: {new Date(item.createdAt).toLocaleString()}</span>}
                    </div>

                    {item.attachmentMeta?.previewDataUrl && (
                      <div className="complaint-thumb">
                        <img src={item.attachmentMeta.previewDataUrl} alt={item.attachmentMeta.name || 'Attachment'} />
                        <span>{item.attachmentMeta.name}</span>
                      </div>
                    )}

                    {item.adminResponse && (
                      <div className="admin-reply-box">
                        <strong>Admin response</strong>
                        <p>{item.adminResponse}</p>
                        {item.resolvedAt && <small>Updated {new Date(item.resolvedAt).toLocaleString()}</small>}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

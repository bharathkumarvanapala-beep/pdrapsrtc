import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, RefreshCw, Search, TicketCheck, XCircle } from 'lucide-react';
import { cancelBooking, fetchBookings, verifyBookingPnr } from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  DemoNoticeBanner,
  formatDateTime,
  useAdminAuth,
} from './adminShared.jsx';

export default function AdminBookings() {
  const auth = useAdminAuth();
  const [bookings, setBookings] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [pnrLookup, setPnrLookup] = useState('');
  const [verifiedBooking, setVerifiedBooking] = useState(null);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [cancelReason, setCancelReason] = useState('Cancelled by admin oversight');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadBookings = useCallback(async () => {
    if (!auth.token) {
      setBookings([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchBookings({}, auth.token);
      setBookings(res?.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const filteredBookings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (!q) return true;
      return [
        b.pnr,
        b.routeId,
        b.tripId,
        b.boardingStop,
        b.alightingStop,
        ...(b.passengers ?? []).map((p) => p.name),
      ].some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [bookings, query, statusFilter]);

  const stats = useMemo(() => {
    const confirmed = bookings.filter((b) => b.status === 'confirmed').length;
    const checkedIn = bookings.filter((b) => b.status === 'checked_in').length;
    const cancelled = bookings.filter((b) => b.status === 'cancelled').length;
    const totalFare = bookings
      .filter((b) => b.status !== 'cancelled')
      .reduce((sum, b) => sum + Number(b.fareTotal ?? 0), 0);
    return { confirmed, checkedIn, cancelled, totalFare };
  }, [bookings]);

  async function handlePnrVerify(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin to verify demonstration PNRs.');
      return;
    }
    if (!pnrLookup.trim()) return;
    setError('');
    setNotice('');
    try {
      const res = await verifyBookingPnr(pnrLookup.trim(), auth.token);
      setVerifiedBooking(res?.data ?? null);
      if (res?.data) setSelectedBooking(res.data);
    } catch (err) {
      setVerifiedBooking(null);
      setError(err.message);
    }
  }

  async function handleCancel(booking) {
    if (!auth.token) return;
    setError('');
    setNotice('');
    try {
      await cancelBooking(booking._id, cancelReason.trim() || 'Admin cancellation', auth.token);
      setNotice(`Demonstration booking ${booking.pnr} cancelled.`);
      setSelectedBooking(null);
      await loadBookings();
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
          <h1>Bookings &amp; PNR Oversight</h1>
          <p>Inspect demonstration reservations, verify PNR codes, and process administrative cancellations.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadBookings()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <DemoNoticeBanner
        auth={auth}
        text="Every booking displayed here is a functional demonstration reservation only — never an official APSRTC OPRS ticket or real payment."
      />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <div className="stats-grid">
        <article className="stat-card">
          <div className="stat-top"><span>Confirmed (demo)</span></div>
          <div className="stat-value">{stats.confirmed}</div>
          <div className="stat-foot"><span>Active reservations</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Checked in</span></div>
          <div className="stat-value">{stats.checkedIn}</div>
          <div className="stat-foot"><span>Verified by crew</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Cancelled</span></div>
          <div className="stat-value">{stats.cancelled}</div>
          <div className="stat-foot"><span>Demo refunds</span></div>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Indicative demo fare</span></div>
          <div className="stat-value">₹{stats.totalFare.toLocaleString()}</div>
          <div className="stat-foot"><span>Non-cancelled bookings</span></div>
        </article>
      </div>

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, alignItems: 'end' }}>
          <form onSubmit={handlePnrVerify} style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
            <label className="form-field" style={{ flex: 1 }}>
              Verify PNR
              <input value={pnrLookup} onChange={(e) => setPnrLookup(e.target.value)} placeholder="Enter demo PNR..." />
            </label>
            <button type="submit" className="button button-primary" style={{ height: 36 }}>
              <Search size={14} /> Verify
            </button>
          </form>
          <label className="form-field">
            Filter bookings
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="PNR, route, stop, passenger..." />
          </label>
          <label className="form-field">
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked in</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
        </div>
        {verifiedBooking && (
          <div className="inline-alert success" style={{ marginBottom: 0 }}>
            <TicketCheck size={15} />
            <span>
              Verified demo PNR <strong>{verifiedBooking.pnr}</strong> · Route {verifiedBooking.routeId} · Seats {verifiedBooking.seats?.join(', ')} · Status: {verifiedBooking.status}
            </span>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Demonstration Reservations ({filteredBookings.length})</h2>
            <p>Click inspect to review seat assignments, passenger details, and cancellation options.</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>PNR</th>
                <th>Route &amp; Journey</th>
                <th>Seats &amp; Passengers</th>
                <th>Fare (Demo)</th>
                <th>Status</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBookings.map((b) => (
                <tr key={b._id}>
                  <td><strong className="bus-code">{b.pnr}</strong></td>
                  <td>
                    <strong>{b.routeId}</strong>
                    <div style={{ fontSize: 8, color: '#829197' }}>
                      {b.boardingStop} → {b.alightingStop}
                    </div>
                  </td>
                  <td>
                    {b.seats?.join(', ') || '—'} ({b.passengers?.length ?? 0} pax)
                    <div style={{ fontSize: 8, color: '#829197' }}>
                      {(b.passengers ?? []).map((p) => p.name).join(', ')}
                    </div>
                  </td>
                  <td>₹{b.fareTotal ?? 0}</td>
                  <td><AdminStatusPill status={b.status} /></td>
                  <td>{formatDateTime(b.createdAt)}</td>
                  <td className="module-actions">
                    <button type="button" className="row-arrow" aria-label={`Inspect ${b.pnr}`} onClick={() => setSelectedBooking(b)}>
                      <Eye size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {!filteredBookings.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20 }}>
                    {auth.token ? 'No demonstration bookings match your filters.' : 'Sign in as Admin above to inspect bookings.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminModal
        open={Boolean(selectedBooking)}
        title={selectedBooking ? `Demo Reservation · ${selectedBooking.pnr}` : ''}
        subtitle="Functional demonstration reservation only — not an official APSRTC ticket."
        onClose={() => setSelectedBooking(null)}
      >
        {selectedBooking && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="tracking-info-grid" style={{ margin: 0 }}>
              <div><span>Route / Bus Type</span><strong>{selectedBooking.routeId} · {selectedBooking.busType}</strong></div>
              <div><span>Status</span><strong>{selectedBooking.status}</strong></div>
              <div><span>Boarding → Alighting</span><strong>{selectedBooking.boardingStop} → {selectedBooking.alightingStop}</strong></div>
              <div><span>Seats / Total Fare</span><strong>{selectedBooking.seats?.join(', ')} · ₹{selectedBooking.fareTotal}</strong></div>
            </div>

            <div>
              <strong style={{ fontSize: 11, color: '#213d49' }}>Passengers</strong>
              <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                {(selectedBooking.passengers ?? []).map((p, idx) => (
                  <div key={`${p.seat}-${idx}`} style={{ padding: 8, borderRadius: 7, background: '#f7fafb', border: '1px solid #e7eef0', fontSize: 10 }}>
                    <strong>Seat {p.seat}:</strong> {p.name} · Age {p.age} · {p.gender} · Concession: {p.concessionType}
                  </div>
                ))}
              </div>
            </div>

            {selectedBooking.qrPayload && (
              <div style={{ padding: 10, borderRadius: 8, background: '#f7faf9', border: '1px solid #e3ece9', fontSize: 9, wordBreak: 'break-all' }}>
                <strong>Demo QR Payload:</strong> {selectedBooking.qrPayload}
              </div>
            )}

            {selectedBooking.status !== 'cancelled' && (
              <div style={{ display: 'grid', gap: 8, borderTop: '1px solid #eef2f3', paddingTop: 10 }}>
                <label className="form-field">
                  Cancellation reason
                  <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                </label>
                <div>
                  <button
                    type="button"
                    className="button"
                    style={{ background: '#b43d32', color: '#fff' }}
                    onClick={() => void handleCancel(selectedBooking)}
                  >
                    <XCircle size={14} /> Cancel demonstration booking
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </AdminModal>
    </div>
  );
}

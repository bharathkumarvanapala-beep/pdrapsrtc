import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Briefcase,
  CheckCircle2,
  LifeBuoy,
  PackageSearch,
  Search,
  TicketCheck,
} from 'lucide-react';
import {
  createLostProperty,
  fetchBookings,
  fetchLostProperty,
  updateAssistanceRequest,
  updateLostProperty,
  verifyBookingPnr,
} from '../../lib/api.js';
import {
  ASSISTANCE_STATUSES,
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewStatusPill,
  LOST_PROPERTY_STATUSES,
  formatDateTime,
  titleCase,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewOperations() {
  const auth = useCrewAuth();
  const { context, assistance, loading, error, setError, refresh } = useCrewContext(auth.token);
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState('pnr');
  const [pnrInput, setPnrInput] = useState(() => searchParams.get('q') ?? '');
  const [verifiedTicket, setVerifiedTicket] = useState(null);
  const [pnrBusy, setPnrBusy] = useState(false);
  const [tripBookings, setTripBookings] = useState([]);
  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);

  const [assistFilter, setAssistFilter] = useState('all');
  const [assistNotes, setAssistNotes] = useState({});
  const [assistBusyId, setAssistBusyId] = useState('');

  const [lostItems, setLostItems] = useState([]);
  const [lostForm, setLostForm] = useState({
    itemSummary: '',
    description: '',
    contactInfo: '',
  });
  const [lostNotes, setLostNotes] = useState({});
  const [lostBusy, setLostBusy] = useState('');
  const [notice, setNotice] = useState('');

  const crew = context?.crew;
  const bus = context?.bus;
  const trip = context?.trip;
  const trips = context?.trips ?? [];
  const depot = context?.depot;
  const [selectedTripId, setSelectedTripId] = useState('');
  const activeTripId = selectedTripId || trip?._id || trips[0]?._id || '';

  const loadOperationsData = useCallback(async () => {
    if (!auth.token) {
      setTripBookings([]);
      setLostItems([]);
      return;
    }
    const [lostRes, bookingsRes] = await Promise.allSettled([
      fetchLostProperty({}, auth.token),
      activeTripId ? fetchBookings({ tripId: activeTripId }, auth.token) : Promise.resolve({ data: [] }),
    ]);

    if (lostRes.status === 'fulfilled') {
      setLostItems(lostRes.value?.data ?? []);
    }
    if (bookingsRes.status === 'fulfilled') {
      setTripBookings(bookingsRes.value?.data ?? []);
      setBookingsUnavailable(false);
    } else if (bookingsRes.reason?.status === 404 || bookingsRes.reason?.status === 403) {
      setBookingsUnavailable(true);
      setTripBookings([]);
    }
  }, [activeTripId, auth.token]);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q) {
      setTab('pnr');
      setPnrInput(q);
    }
  }, [searchParams]);

  useEffect(() => {
    void loadOperationsData();
  }, [loadOperationsData]);

  async function handleVerifyPnr(event) {
    event.preventDefault();
    const cleaned = pnrInput.trim().toUpperCase();
    if (!cleaned) return;
    setPnrBusy(true);
    setError('');
    setNotice('');
    setVerifiedTicket(null);
    try {
      const res = await verifyBookingPnr(cleaned, auth.token);
      const payload = res?.data ?? res;
      const booking = payload?.booking ?? payload;
      setVerifiedTicket({
        ...booking,
        valid: payload?.valid ?? ['confirmed', 'checked_in', 'completed'].includes(booking?.status),
        tripInfo: payload?.trip ?? null,
        routeInfo: payload?.route ?? null,
        busInfo: payload?.bus ?? null,
        passengerInfo: payload?.passenger ?? null,
        demoNotice: payload?.demoNotice ?? booking?.demoNotice,
      });
      setNotice(`Verified PNR ${cleaned}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setPnrBusy(false);
    }
  }

  async function handleAssistanceUpdate(item, nextStatus) {
    setAssistBusyId(item._id);
    setError('');
    setNotice('');
    try {
      await updateAssistanceRequest(
        item._id,
        {
          status: nextStatus,
          ...(assistNotes[item._id] !== undefined ? { crewNotes: assistNotes[item._id] } : {}),
        },
        auth.token,
      );
      setNotice(`Assistance ${item.reference} updated to ${titleCase(nextStatus)}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setAssistBusyId('');
    }
  }

  async function handleCreateLostItem(event) {
    event.preventDefault();
    setLostBusy('create');
    setError('');
    setNotice('');
    try {
      await createLostProperty(
        {
          tripId: trip?._id || '',
          busId: bus?._id || '',
          routeCode: trip?.routeId || bus?.routeId || '',
          depotId: depot?._id || crew?.depotId || '',
          itemSummary: lostForm.itemSummary,
          description: lostForm.description,
          contactInfo: lostForm.contactInfo,
        },
        auth.token,
      );
      setLostForm({ itemSummary: '', description: '', contactInfo: '' });
      setNotice('Lost property item logged as found by crew.');
      await loadOperationsData();
    } catch (err) {
      setError(err.message);
    } finally {
      setLostBusy('');
    }
  }

  async function handleUpdateLostStatus(item, status) {
    setLostBusy(item._id);
    setError('');
    setNotice('');
    try {
      await updateLostProperty(
        item._id,
        {
          status,
          ...(lostNotes[item._id] ? { claimNotes: lostNotes[item._id] } : {}),
        },
        auth.token,
      );
      setNotice(`Lost property ${item.reference} marked ${titleCase(status)}.`);
      await loadOperationsData();
    } catch (err) {
      setError(err.message);
    } finally {
      setLostBusy('');
    }
  }

  const filteredAssistance = assistance.filter(
    (item) => assistFilter === 'all' || item.status === assistFilter,
  );

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            CREW PORTAL · PASSENGER & PNR OPERATIONS
          </div>
          <h1>PNR Verification, Assistance & Lost Property</h1>
          <p>Verify demonstration reservation PNRs, resolve passenger assistance requests, and log found property for depot handoff.</p>
        </div>
      </div>

      <CrewAuthGate auth={auth} onSignedIn={() => { void refresh(); void loadOperationsData(); }} />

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
          <CrewIdentityStrip
            auth={auth}
            crew={crew}
            depot={depot}
            onRefresh={() => {
              void refresh();
              void loadOperationsData();
            }}
            refreshing={loading}
          />

          <div className="assistance-tabs" style={{ marginTop: 14 }}>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'pnr' ? 'active' : ''}`}
              onClick={() => setTab('pnr')}
            >
              <TicketCheck size={14} /> PNR Verify & Trip Bookings
            </button>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'assistance' ? 'active' : ''}`}
              onClick={() => setTab('assistance')}
            >
              <LifeBuoy size={14} /> Assistance Queue ({assistance.filter((a) => a.status !== 'resolved').length})
            </button>
            <button
              type="button"
              className={`portal-tab-btn ${tab === 'lost' ? 'active' : ''}`}
              onClick={() => setTab('lost')}
            >
              <Briefcase size={14} /> Lost Property ({lostItems.length})
            </button>
          </div>

          {tab === 'pnr' && (
            <div className="dashboard-grid">
              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Verify Demonstration PNR</h2>
                    <p>Check passenger boarding eligibility, seat numbers, and concession details.</p>
                  </div>
                  <TicketCheck size={18} style={{ color: '#0d9584' }} />
                </div>

                <form className="filter-bar" style={{ marginBottom: 0 }} onSubmit={handleVerifyPnr}>
                  <input
                    style={{ flex: 1, minWidth: 200 }}
                    type="text"
                    required
                    value={pnrInput}
                    onChange={(event) => setPnrInput(event.target.value)}
                    placeholder="Enter PNR (e.g. DEMO-PNR-401201)"
                  />
                  <button type="submit" className="button button-primary" disabled={pnrBusy}>
                    <Search size={14} /> {pnrBusy ? 'Verifying…' : 'Verify PNR'}
                  </button>
                </form>

                {verifiedTicket && (
                  <div className="digital-ticket">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pnr-badge">{verifiedTicket.pnr}</span>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <CrewStatusPill
                          status={verifiedTicket.valid ? 'confirmed' : 'cancelled'}
                          label={verifiedTicket.valid ? 'VALID FOR BOARDING' : 'NOT VALID'}
                        />
                        <CrewStatusPill status={verifiedTicket.status} />
                      </div>
                    </div>
                    <div className="tracking-info-grid" style={{ margin: 0, background: '#fff' }}>
                      <div>
                        <span>Boarding → Alighting</span>
                        <strong>{verifiedTicket.boardingStop} → {verifiedTicket.alightingStop}</strong>
                      </div>
                      <div>
                        <span>Seats</span>
                        <strong>{(verifiedTicket.seats ?? []).join(', ') || '—'}</strong>
                      </div>
                      <div>
                        <span>Route / Trip</span>
                        <strong>
                          {verifiedTicket.routeInfo?.name || verifiedTicket.routeId}
                          {verifiedTicket.tripInfo?.tripCode ? ` · ${verifiedTicket.tripInfo.tripCode}` : ''}
                        </strong>
                      </div>
                      <div>
                        <span>Date & Demo Fare</span>
                        <strong>{verifiedTicket.journeyDate || 'Today'} · ₹{verifiedTicket.fareTotal ?? 0}</strong>
                      </div>
                    </div>
                    {verifiedTicket.passengers?.length > 0 && (
                      <div style={{ fontSize: 10, color: '#2b4752' }}>
                        <strong>Passengers:</strong>{' '}
                        {verifiedTicket.passengers
                          .map((p) => `${p.name} (Seat ${p.seat}${p.concessionType && p.concessionType !== 'none' ? ` · ${titleCase(p.concessionType)}` : ''})`)
                          .join(', ')}
                      </div>
                    )}
                    <small style={{ fontSize: 8, color: '#6b7e84' }}>
                      {verifiedTicket.demoNotice || 'Functional demonstration reservation only; not an official APSRTC ticket.'}
                    </small>
                  </div>
                )}
              </div>

              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Authorized Trip Bookings</h2>
                    <p>Scoped passenger manifest for your assigned trip.</p>
                  </div>
                  <span className="status-pill monitoring">
                    <i /> {tripBookings.length} booking(s)
                  </span>
                </div>

                {trips.length > 0 && (
                  <label className="form-field">
                    Assigned Trip Manifest
                    <select value={activeTripId} onChange={(event) => setSelectedTripId(event.target.value)}>
                      {trips.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.tripCode} · {item.routeId} ({titleCase(item.status)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {bookingsUnavailable ? (
                  <div className="inline-alert warning" style={{ margin: 0 }}>
                    <span>Trip booking manifest endpoint is not enabled or unauthorized for this trip; use direct PNR verification on the left.</span>
                  </div>
                ) : tripBookings.length ? (
                  <div className="module-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>PNR</th>
                          <th>Boarding → Alighting</th>
                          <th>Seats</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tripBookings.map((booking) => (
                          <tr key={booking._id}>
                            <td><span className="pnr-badge">{booking.pnr}</span></td>
                            <td>{booking.boardingStop} → {booking.alightingStop}</td>
                            <td>{(booking.seats ?? []).join(', ')}</td>
                            <td><CrewStatusPill status={booking.status} /></td>
                            <td>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ height: 26, padding: '0 8px' }}
                                onClick={() =>
                                  setVerifiedTicket({
                                    ...booking,
                                    valid: ['confirmed', 'checked_in', 'completed'].includes(booking.status),
                                  })
                                }
                              >
                                Inspect
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state">
                    <TicketCheck size={20} />
                    <strong>No bookings listed for this trip</strong>
                    <span>Try verifying PNR `DEMO-PNR-401201` (Paderu–Visakhapatnam demo reservation).</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'assistance' && (
            <div className="panel">
              <div className="panel-heading" style={{ marginBottom: 12 }}>
                <div>
                  <h2>Passenger Assistance Queue</h2>
                  <p>Wheelchair, elderly, medical, luggage, and boarding assistance requests.</p>
                </div>
                <select
                  aria-label="Filter assistance requests"
                  value={assistFilter}
                  onChange={(event) => setAssistFilter(event.target.value)}
                  style={{ height: 32, borderRadius: 6, border: '1px solid #e2e9eb', padding: '0 8px', fontSize: 10 }}
                >
                  <option value="all">All Statuses</option>
                  {ASSISTANCE_STATUSES.map((status) => (
                    <option key={status} value={status}>{titleCase(status)}</option>
                  ))}
                </select>
              </div>

              {filteredAssistance.length ? (
                <div className="complaint-list">
                  {filteredAssistance.map((item) => (
                    <div key={item._id} className="complaint-card">
                      <div className="complaint-card-head">
                        <div>
                          <span className="pnr-badge">{item.reference}</span>
                          <h3>{titleCase(item.category)} Assistance</h3>
                        </div>
                        <CrewStatusPill status={item.status} />
                      </div>
                      <p>{item.description}</p>
                      <div className="complaint-meta">
                        <span>Stop: {item.stopCode || '—'}</span>
                        <span>Trip: {item.tripId || '—'}</span>
                        <span>Requested: {formatDateTime(item.createdAt)}</span>
                      </div>
                      <div className="assist-inline-fields">
                        <input
                          type="text"
                          value={assistNotes[item._id] ?? item.crewNotes ?? ''}
                          onChange={(event) => setAssistNotes((prev) => ({ ...prev, [item._id]: event.target.value }))}
                          placeholder="Crew action note (e.g. Wheelchair ramp deployed at Platform 2)"
                        />
                        {ASSISTANCE_STATUSES.filter((s) => s !== 'open').map((nextStatus) => (
                          <button
                            key={nextStatus}
                            type="button"
                            className={`button ${item.status === nextStatus ? 'button-primary' : 'button-secondary'}`}
                            disabled={assistBusyId === item._id}
                            onClick={() => void handleAssistanceUpdate(item, nextStatus)}
                          >
                            {titleCase(nextStatus)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <LifeBuoy size={20} />
                  <strong>No assistance requests match this filter</strong>
                  <span>Passenger requests appear automatically in real time.</span>
                </div>
              )}
            </div>
          )}

          {tab === 'lost' && (
            <div className="dashboard-grid">
              <form className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }} onSubmit={handleCreateLostItem}>
                <div className="panel-heading">
                  <div>
                    <h2>Log Found Property</h2>
                    <p>Record items found onboard so depot staff and passengers can track recovery.</p>
                  </div>
                  <PackageSearch size={18} style={{ color: '#0d9584' }} />
                </div>

                <label className="form-field">
                  Item Summary
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={lostForm.itemSummary}
                    onChange={(event) => setLostForm((prev) => ({ ...prev, itemSummary: event.target.value }))}
                    placeholder="e.g. Black backpack near seat 14"
                  />
                </label>

                <label className="form-field">
                  Description & Seat / Stop Context
                  <textarea
                    required
                    rows={3}
                    maxLength={1500}
                    value={lostForm.description}
                    onChange={(event) => setLostForm((prev) => ({ ...prev, description: event.target.value }))}
                    placeholder="Describe identifying marks, contents visible, and stop where found."
                  />
                </label>

                <label className="form-field">
                  Crew / Depot Contact Reference
                  <input
                    type="text"
                    maxLength={200}
                    value={lostForm.contactInfo}
                    onChange={(event) => setLostForm((prev) => ({ ...prev, contactInfo: event.target.value }))}
                    placeholder={depot?.phone ? `Depot enquiry ${depot.phone}` : 'Conductor / Depot desk phone'}
                  />
                </label>

                <button type="submit" className="button button-primary" style={{ justifySelf: 'start' }} disabled={lostBusy === 'create'}>
                  <CheckCircle2 size={15} /> {lostBusy === 'create' ? 'Logging item…' : 'Log Found Item'}
                </button>
              </form>

              <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div className="panel-heading">
                  <div>
                    <h2>Lost & Found Register</h2>
                    <p>Update handoff status (`found_by_crew` → `at_depot` → `claimed`).</p>
                  </div>
                  <span className="status-pill monitoring">
                    <i /> {lostItems.length} item(s)
                  </span>
                </div>

                {lostItems.length ? (
                  <div className="complaint-list" style={{ maxHeight: 460, overflowY: 'auto' }}>
                    {lostItems.map((item) => (
                      <div key={item._id} className="complaint-card">
                        <div className="complaint-card-head">
                          <div>
                            <span className="pnr-badge">{item.reference}</span>
                            <h3>{item.itemSummary}</h3>
                          </div>
                          <CrewStatusPill status={item.status} />
                        </div>
                        <p>{item.description}</p>
                        <div className="complaint-meta">
                          <span>By: {titleCase(item.reportedByRole)}</span>
                          <span>Route: {item.routeCode || '—'}</span>
                          <span>Logged: {formatDateTime(item.createdAt)}</span>
                        </div>
                        <div className="assist-inline-fields">
                          <input
                            type="text"
                            value={lostNotes[item._id] ?? item.claimNotes ?? ''}
                            onChange={(event) => setLostNotes((prev) => ({ ...prev, [item._id]: event.target.value }))}
                            placeholder="Depot handoff / claim notes"
                          />
                          <select
                            aria-label={`Update status for ${item.reference}`}
                            value={item.status}
                            disabled={lostBusy === item._id}
                            onChange={(event) => void handleUpdateLostStatus(item, event.target.value)}
                          >
                            <option value="reported">Reported</option>
                            {LOST_PROPERTY_STATUSES.map((status) => (
                              <option key={status} value={status}>{titleCase(status)}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <Briefcase size={20} />
                    <strong>No lost property records</strong>
                    <span>Items logged by passengers or crew appear here.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <CrewSafetyNotice gpsSource={context?.gpsSource} />
        </>
      )}
    </div>
  );
}

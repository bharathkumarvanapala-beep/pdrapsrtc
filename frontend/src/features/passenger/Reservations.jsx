import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Ban,
  BusFront,
  CheckCircle2,
  Clock3,
  Copy,
  Info,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Ticket,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  cancelBooking,
  createBooking,
  createDemoSession,
  fetchAuthStatus,
  fetchBookings,
  fetchFleet,
  fetchPassengerMe,
  fetchTripSeats,
  onAuthChange,
  readActiveToken,
  readActiveUser,
} from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';

const SERVICE_TYPES = [
  'All',
  'Pallevelugu',
  'Metro Express',
  'Express',
  'Ultra Deluxe',
  'Super Luxury',
  'Indra',
];

const BUS_TYPE_MULTIPLIER = {
  Pallevelugu: 1.0,
  'Metro Express': 1.1,
  Express: 1.25,
  'Ultra Deluxe': 1.5,
  'Super Luxury': 1.75,
  Indra: 2.0,
};

const CONCESSION_OPTIONS = [
  { value: 'none', label: 'Adult / Standard (0% off)', discount: 0 },
  { value: 'senior_citizen', label: 'Senior Citizen (25% demo off)', discount: 0.25 },
  { value: 'student', label: 'Student Pass (25% demo off)', discount: 0.25 },
  { value: 'divyangjan', label: 'Divyangjan (50% demo off)', discount: 0.5 },
];

const CONCESSION_DISCOUNT = Object.fromEntries(CONCESSION_OPTIONS.map((item) => [item.value, item.discount]));

function todayDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatTime(value) {
  if (!value) return 'Scheduled';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Scheduled';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalize(value) {
  return String(value ?? '').trim().toLowerCase();
}

function resolveStopIndex(stops, target) {
  const q = normalize(target);
  if (!q || !Array.isArray(stops)) return -1;
  const exact = stops.findIndex((item) => normalize(item) === q);
  if (exact >= 0) return exact;
  return stops.findIndex((item) => normalize(item).includes(q) || q.includes(normalize(item)));
}

function buildQrMatrix(payload) {
  const size = 21;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (startR, startC) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = startR + r;
        const cc = startC + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = false;
        } else {
          const outer = r === 0 || r === 6 || c === 0 || c === 6;
          const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[rr][cc] = outer || inner;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  let hash = 2166136261;
  const text = String(payload || 'APSRTC-DEMO');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let state = hash >>> 0 || 1337;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r][c]) continue;
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      grid[r][c] = ((state >>> 0) % 100) < 48;
    }
  }
  return grid;
}

function DemoQrSvg({ payload, pnr }) {
  const matrix = useMemo(() => buildQrMatrix(payload), [payload]);
  const size = matrix.length;
  return (
    <svg
      width="124"
      height="124"
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
      role="img"
      aria-label={`Demonstration QR code for ${pnr}`}
      style={{ display: 'block', background: '#fff' }}
    >
      <rect x="-2" y="-2" width={size + 4} height={size + 4} fill="#ffffff" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#142f40" /> : null,
        ),
      )}
    </svg>
  );
}

export default function Reservations() {
  const [searchParams] = useSearchParams();
  const [routes, setRoutes] = useState([]);
  const [trips, setTrips] = useState([]);
  const [buses, setBuses] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [passengerProfile, setPassengerProfile] = useState(null);

  const [authToken, setAuthToken] = useState(() => readActiveToken('passenger'));
  const [authUser, setAuthUser] = useState(() => readActiveUser('passenger'));

  const [serviceFilter, setServiceFilter] = useState('All');
  const [selectedRouteCode, setSelectedRouteCode] = useState(searchParams.get('route') || '');
  const [selectedTripId, setSelectedTripId] = useState(searchParams.get('tripId') || '');
  const [seatInventory, setSeatInventory] = useState(null);
  const [travelDate, setTravelDate] = useState(todayDate());
  const [boardingStop, setBoardingStop] = useState(searchParams.get('from') || '');
  const [alightingStop, setAlightingStop] = useState(searchParams.get('to') || '');

  const [selectedSeats, setSelectedSeats] = useState([]);
  const [passengerDetails, setPassengerDetails] = useState({});
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historyQuery, setHistoryQuery] = useState('');

  const [activeTicket, setActiveTicket] = useState(null);
  const [cancellingId, setCancellingId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [copiedText, setCopiedText] = useState('');

  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingSeats, setLoadingSeats] = useState(false);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingInDemo, setSigningInDemo] = useState(false);
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const isPassengerAuth = Boolean(authToken && (!authUser?.role || authUser.role === 'passenger'));

  const syncAuth = useCallback(() => {
    const token = readActiveToken('passenger');
    const user = readActiveUser('passenger');
    setAuthToken(token);
    setAuthUser(user);
  }, []);

  useEffect(() => {
    syncAuth();
    fetchAuthStatus()
      .then((res) => setDemoAuthEnabled(Boolean(res?.data?.demoAuthEnabled)))
      .catch(() => {});
    return onAuthChange(syncAuth);
  }, [syncAuth]);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [routeRes, tripRes, fleetRes] = await Promise.all([
        apiRequest('/routes'),
        apiRequest('/trips'),
        fetchFleet(),
      ]);
      const nextRoutes = routeRes.data ?? [];
      const nextTrips = (tripRes.data ?? []).filter((item) => !['cancelled', 'completed'].includes(item.status));
      setRoutes(nextRoutes);
      setTrips(nextTrips);
      setBuses(fleetRes.data ?? []);

      setSelectedTripId((current) => {
        if (current && nextTrips.some((t) => t._id === current)) return current;
        const paramRoute = searchParams.get('route');
        if (paramRoute) {
          const matchedTrip = nextTrips.find((t) => t.routeId === paramRoute);
          if (matchedTrip) return matchedTrip._id;
        }
        return nextTrips[0]?._id ?? '';
      });
    } catch (err) {
      setError(`${err.message}. Start the backend to load demonstration trips and seat maps.`);
    } finally {
      setLoadingCatalog(false);
    }
  }, [searchParams]);

  const loadSeatInventory = useCallback(async (tripId) => {
    if (!tripId) {
      setSeatInventory(null);
      return;
    }
    setLoadingSeats(true);
    try {
      const res = await fetchTripSeats(tripId);
      const data = res?.data ?? null;
      setSeatInventory(data);
      const stops = data?.stops ?? [];
      if (stops.length >= 2) {
        setBoardingStop((prev) => (stops.includes(prev) ? prev : stops[0]));
        setAlightingStop((prev) => (stops.includes(prev) && prev !== stops[0] ? prev : stops[stops.length - 1]));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingSeats(false);
    }
  }, []);

  const loadPassengerBookings = useCallback(async () => {
    if (!isPassengerAuth) {
      setBookings([]);
      setPassengerProfile(null);
      return;
    }
    setLoadingBookings(true);
    try {
      const [bookingsRes, profileRes] = await Promise.allSettled([
        fetchBookings({}, authToken),
        fetchPassengerMe(authToken),
      ]);
      if (bookingsRes.status === 'fulfilled') {
        setBookings(bookingsRes.value?.data ?? []);
      }
      if (profileRes.status === 'fulfilled') {
        setPassengerProfile(profileRes.value?.data?.passenger ?? null);
      }
    } catch {
      // Ignore transient refresh failure
    } finally {
      setLoadingBookings(false);
    }
  }, [authToken, isPassengerAuth]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (selectedTripId) {
      setSelectedSeats([]);
      loadSeatInventory(selectedTripId);
    }
  }, [selectedTripId, loadSeatInventory]);

  useEffect(() => {
    loadPassengerBookings();
  }, [loadPassengerBookings]);

  useEffect(() => {
    const socket = getDemoSocket('passenger');
    const handleUpdate = (payload) => {
      if (!payload?.collection || ['bookings', 'trips'].includes(payload.collection)) {
        if (selectedTripId) loadSeatInventory(selectedTripId);
        if (isPassengerAuth) loadPassengerBookings();
      }
    };
    socket.on('demo:data-updated', handleUpdate);
    return () => socket.off('demo:data-updated', handleUpdate);
  }, [selectedTripId, isPassengerAuth, loadSeatInventory, loadPassengerBookings]);

  const enrichedTrips = useMemo(() => {
    const routeMap = new Map(routes.map((r) => [r.code, r]));
    const busMap = new Map(buses.map((b) => [b._id, b]));
    return trips.map((trip) => {
      const route = routeMap.get(trip.routeId);
      const bus = busMap.get(trip.busId);
      const busType = trip.busType || bus?.busType || route?.serviceType || 'Express';
      return {
        ...trip,
        route,
        bus,
        busType,
        routeName: route?.name ?? trip.routeId,
        busNumber: bus?.busNumber ?? 'Assigned Bus',
      };
    });
  }, [trips, routes, buses]);

  const filteredTrips = useMemo(() => {
    return enrichedTrips.filter((trip) => {
      if (selectedRouteCode && trip.routeId !== selectedRouteCode) return false;
      if (serviceFilter !== 'All' && trip.busType !== serviceFilter) return false;
      return true;
    });
  }, [enrichedTrips, selectedRouteCode, serviceFilter]);

  useEffect(() => {
    if (filteredTrips.length > 0 && !filteredTrips.some((t) => t._id === selectedTripId)) {
      setSelectedTripId(filteredTrips[0]._id);
    }
  }, [filteredTrips, selectedTripId]);

  const selectedTrip = enrichedTrips.find((t) => t._id === selectedTripId) ?? null;

  const farePreview = useMemo(() => {
    if (!selectedTrip || !seatInventory) return null;
    const stops = seatInventory.stops ?? [];
    let segmentRatio = 1;
    if (stops.length >= 2 && boardingStop && alightingStop) {
      const bIdx = resolveStopIndex(stops, boardingStop);
      const aIdx = resolveStopIndex(stops, alightingStop);
      if (bIdx >= 0 && aIdx >= 0 && bIdx !== aIdx) {
        segmentRatio = Math.max(0.25, Math.abs(aIdx - bIdx) / (stops.length - 1));
      }
    }
    const baseFull = Number(seatInventory.fareInr) || Number(selectedTrip.fare) || Math.round(
      ((selectedTrip.route?.baseFare ?? 15) + (selectedTrip.route?.distanceKm ?? 40) * (selectedTrip.route?.farePerKm ?? 1.2))
      * (BUS_TYPE_MULTIPLIER[seatInventory.busType] ?? 1.25),
    );
    const farePerSeat = Math.max(15, Math.round(baseFull * segmentRatio));
    const seatRows = selectedSeats.map((seat) => {
      const detail = passengerDetails[seat] ?? {};
      const concessionType = detail.concessionType || 'none';
      const discountRate = CONCESSION_DISCOUNT[concessionType] ?? 0;
      const finalFare = Math.max(10, Math.round(farePerSeat * (1 - discountRate)));
      return { seat, farePerSeat, discount: farePerSeat - finalFare, finalFare };
    });
    const baseSubtotal = farePerSeat * selectedSeats.length;
    const totalFare = seatRows.reduce((sum, row) => sum + row.finalFare, 0);
    return {
      farePerSeat,
      baseSubtotal,
      totalDiscount: baseSubtotal - totalFare,
      totalFare,
      segmentPercent: Math.round(segmentRatio * 100),
    };
  }, [selectedTrip, seatInventory, boardingStop, alightingStop, selectedSeats, passengerDetails]);

  const seatRows = useMemo(() => {
    const seats = seatInventory?.seats ?? [];
    const grouped = [];
    for (let i = 0; i < seats.length; i += 4) {
      grouped.push({
        rowNumber: Math.floor(i / 4) + 1,
        left: seats.slice(i, i + 2),
        right: seats.slice(i + 2, i + 4),
      });
    }
    return grouped;
  }, [seatInventory]);

  const filteredBookings = useMemo(() => {
    const q = normalize(historyQuery);
    return bookings.filter((item) => {
      if (historyFilter !== 'all' && item.status !== historyFilter) return false;
      if (!q) return true;
      return [item.pnr, item.routeId, item.routeName, item.boardingStop, item.alightingStop]
        .some((val) => normalize(val).includes(q));
    });
  }, [bookings, historyFilter, historyQuery]);

  async function handleStartDemoSession() {
    setSigningInDemo(true);
    setError('');
    setNotice('');
    try {
      const session = await createDemoSession('passenger');
      setAuthToken(session.token);
      setAuthUser(session.user);
      setNotice(`Signed in as demo passenger ${session.user?.displayName || 'Aarav Kumar'}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSigningInDemo(false);
    }
  }

  function toggleSeat(code) {
    setError('');
    setSelectedSeats((current) => {
      if (current.includes(code)) {
        return current.filter((seat) => seat !== code);
      }
      if (current.length >= 6) {
        setError('You can select up to 6 seats in one demonstration booking.');
        return current;
      }
      const next = [...current, code];
      setPassengerDetails((prev) => {
        if (prev[code]) return prev;
        const defaultName =
          current.length === 0
            ? passengerProfile?.displayName || authUser?.displayName || ''
            : '';
        return {
          ...prev,
          [code]: { name: defaultName, age: 28, gender: 'prefer_not_to_say', concessionType: 'none' },
        };
      });
      return next;
    });
  }

  function updatePassengerField(seat, field, value) {
    setPassengerDetails((prev) => ({
      ...prev,
      [seat]: {
        ...(prev[seat] ?? { name: '', age: 28, gender: 'prefer_not_to_say', concessionType: 'none' }),
        [field]: value,
      },
    }));
  }

  function applySavedPassenger(saved) {
    const targetSeat =
      selectedSeats.find((seat) => !passengerDetails[seat]?.name?.trim()) ?? selectedSeats[0];
    if (!targetSeat) {
      setError('Select a seat on the coach layout first, then tap a saved co-traveller.');
      return;
    }
    setPassengerDetails((prev) => ({
      ...prev,
      [targetSeat]: {
        name: saved.name || '',
        age: saved.age || 30,
        gender: saved.gender || 'prefer_not_to_say',
        concessionType: saved.concessionType || 'none',
      },
    }));
    setNotice(`Filled seat ${targetSeat} from saved co-traveller "${saved.name}".`);
  }

  async function handleSubmitBooking(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!isPassengerAuth) {
      setError('Sign in as a Passenger (or start the 1-click Demo Passenger session above) to confirm a demonstration booking.');
      return;
    }
    if (!selectedTripId || selectedSeats.length === 0) {
      setError('Select a trip and at least one available seat.');
      return;
    }
    if (!boardingStop || !alightingStop || normalize(boardingStop) === normalize(alightingStop)) {
      setError('Choose two different boarding and alighting stops.');
      return;
    }

    const passengersPayload = selectedSeats.map((seat) => {
      const entry = passengerDetails[seat] ?? {};
      return {
        seat,
        name: String(entry.name ?? '').trim() || passengerProfile?.displayName || authUser?.displayName || 'Demo Passenger',
        age: Number(entry.age) || 28,
        gender: entry.gender || 'prefer_not_to_say',
        concessionType: entry.concessionType || 'none',
      };
    });

    setSubmitting(true);
    try {
      const response = await createBooking(
        {
          tripId: selectedTripId,
          boardingStop,
          alightingStop,
          journeyDate: travelDate,
          seats: selectedSeats,
          passengers: passengersPayload,
        },
        authToken,
      );
      const created = response.data;
      setSelectedSeats([]);
      setNotice(
        `Confirmed demonstration booking ${created.pnr} (₹${created.fareTotal}). Not an official APSRTC ticket or payment.`,
      );
      setActiveTicket(created);
      await Promise.all([loadSeatInventory(selectedTripId), loadPassengerBookings(), loadCatalog()]);
    } catch (err) {
      setError(err.message);
      if (selectedTripId) loadSeatInventory(selectedTripId);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmCancel(bookingId) {
    setError('');
    setNotice('');
    try {
      const res = await cancelBooking(bookingId, cancelReason || 'Cancelled by passenger', authToken);
      const updated = res.data;
      setCancellingId('');
      setCancelReason('');
      setNotice(
        `Cancelled ${updated.pnr}. Demo refund marked processed: ₹${updated.refundAmount} (no real money involved).`,
      );
      if (activeTicket?._id === updated._id) setActiveTicket(updated);
      await Promise.all([loadPassengerBookings(), selectedTripId ? loadSeatInventory(selectedTripId) : Promise.resolve()]);
    } catch (err) {
      setError(err.message);
    }
  }

  function handleCopy(text, label) {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setCopiedText(label);
        setTimeout(() => setCopiedText(''), 2000);
      }).catch(() => {});
    }
  }

  const savedPassengers = passengerProfile?.savedPassengers ?? [];

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PASSENGER RESERVATIONS · DEMO TICKETING
          </div>
          <h1>Demonstration Booking &amp; Digital Ticket</h1>
          <p>
            Select a demonstration service, pick seats on a 2+2 coach layout, compute server-side fares,
            and inspect your PNR &amp; QR digital ticket.
          </p>
        </div>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            loadCatalog();
            if (selectedTripId) loadSeatInventory(selectedTripId);
            if (isPassengerAuth) loadPassengerBookings();
          }}
        >
          <RefreshCw size={14} /> Refresh inventory
        </button>
      </div>

      <div className="reservation-warning" role="note">
        <ShieldAlert size={18} />
        <div>
          <strong>Functional Demonstration Reservation Only — Not an Official APSRTC Ticket or Payment</strong>
          <span>
            Bookings, PNRs, QR payloads, fares, and refunds created here are persisted solely inside this
            application&apos;s demonstration database. No real payment is processed and no official APSRTC OPRS
            ticket is issued (official portal: apsrtconline.in).
          </span>
        </div>
      </div>

      <div
        className="panel"
        style={{
          padding: '12px 15px',
          marginBottom: '13px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <UserCheck size={17} color={isPassengerAuth ? '#0d9584' : '#8a621f'} />
          <div>
            <strong style={{ display: 'block', fontSize: '11px', color: '#1b3542' }}>
              {isPassengerAuth
                ? `Signed in as ${authUser?.displayName || passengerProfile?.displayName || 'Passenger'}`
                : 'Passenger authentication required to reserve seats & view personal booking history'}
            </strong>
            <span style={{ fontSize: '9px', color: '#6b7e86' }}>
              {isPassengerAuth
                ? `Session mode: ${authUser?.demo ? 'Demonstration Passenger' : 'Registered Account'}`
                : 'Start a 1-click demo session or sign in / register on the Profile screen.'}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!isPassengerAuth && demoAuthEnabled && (
            <button
              type="button"
              className="button button-primary"
              disabled={signingInDemo}
              onClick={handleStartDemoSession}
            >
              {signingInDemo ? 'Starting...' : 'Start Demo Passenger Session'}
            </button>
          )}
          <Link to="/passenger/profile" className={`button ${!isPassengerAuth && !demoAuthEnabled ? 'button-primary' : 'button-secondary'}`}>
            {isPassengerAuth ? 'Manage Profile & Co-travellers' : 'Sign in / Register'}
          </Link>
        </div>
      </div>

      {error && <div className="inline-alert error" style={{ marginBottom: '12px' }}>{error}</div>}
      {notice && <div className="inline-alert success" style={{ marginBottom: '12px' }}>{notice}</div>}

      <div className="reservation-layout">
        {/* Left: Trip selection, Seat map, Passenger details, Fare & Confirm */}
        <section className="panel reservation-form-panel">
          <div className="passenger-subhead">
            <strong>1. Choose service &amp; trip</strong>
            <span>DEMO SERVER INVENTORY</span>
          </div>

          <form onSubmit={handleSubmitBooking}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
              <label className="form-field">
                Route filter
                <select
                  value={selectedRouteCode}
                  onChange={(event) => setSelectedRouteCode(event.target.value)}
                >
                  <option value="">All active routes ({routes.length})</option>
                  {routes.map((route) => (
                    <option key={route.code} value={route.code}>
                      {route.code} · {route.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                Service type
                <select
                  value={serviceFilter}
                  onChange={(event) => setServiceFilter(event.target.value)}
                >
                  {SERVICE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="form-field">
              Scheduled / active trip
              <select
                value={selectedTripId}
                onChange={(event) => setSelectedTripId(event.target.value)}
                disabled={loadingCatalog || filteredTrips.length === 0}
              >
                {filteredTrips.length === 0 ? (
                  <option value="">No trips match current filters</option>
                ) : (
                  filteredTrips.map((trip) => (
                    <option key={trip._id} value={trip._id}>
                      {trip.tripCode} · {trip.routeId} ({trip.busType}) · {formatTime(trip.scheduledDeparture)} · ₹{trip.fare || '—'}
                    </option>
                  ))
                )}
              </select>
            </label>

            {selectedTrip && (
              <div className="reservation-summary">
                <div>
                  <BusFront size={15} />
                  <span>Service &amp; bus</span>
                  <strong>{selectedTrip.busType} · {selectedTrip.busNumber}</strong>
                </div>
                <div>
                  <Clock3 size={15} />
                  <span>Departure &amp; status</span>
                  <strong>
                    {formatTime(selectedTrip.scheduledDeparture)} ({selectedTrip.status.replace('_', ' ')})
                  </strong>
                </div>
                <div>
                  <Users size={15} />
                  <span>Seats available</span>
                  <strong>
                    {seatInventory
                      ? `${seatInventory.availableSeats.length} / ${seatInventory.capacity}`
                      : 'Loading...'}
                  </strong>
                </div>
                <div>
                  <Ticket size={15} />
                  <span>Base full-route fare</span>
                  <strong>{seatInventory ? `₹${seatInventory.fareInr}` : '—'}</strong>
                </div>
                <small>
                  {selectedTrip.routeName} · Live demonstration seat inventory (no official APSRTC seat lock).
                </small>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
              <label className="form-field">
                Boarding stop
                <select
                  value={boardingStop}
                  onChange={(event) => setBoardingStop(event.target.value)}
                  disabled={!seatInventory?.stops?.length}
                  required
                >
                  {(seatInventory?.stops ?? []).map((stop) => (
                    <option key={`board-${stop}`} value={stop}>
                      {stop}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                Alighting stop
                <select
                  value={alightingStop}
                  onChange={(event) => setAlightingStop(event.target.value)}
                  disabled={!seatInventory?.stops?.length}
                  required
                >
                  {(seatInventory?.stops ?? []).map((stop) => (
                    <option key={`alight-${stop}`} value={stop} disabled={stop === boardingStop}>
                      {stop}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                Travel date
                <input
                  type="date"
                  min={todayDate()}
                  value={travelDate}
                  onChange={(event) => setTravelDate(event.target.value)}
                  required
                />
              </label>
            </div>

            {/* Seat map */}
            <div style={{ marginTop: '4px' }}>
              <div className="seat-grid-heading">
                <strong>2. Select seats (max 6) — 2+2 coach layout</strong>
                <span>{selectedSeats.length} selected</span>
              </div>

              {loadingSeats ? (
                <div className="empty-state"><span>Loading live seat layout...</span></div>
              ) : seatRows.length > 0 ? (
                <div
                  style={{
                    background: '#f7faf9',
                    border: '1px solid #edf1f1',
                    borderRadius: '8px',
                    padding: '11px',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '8px',
                      fontWeight: 700,
                      color: '#73888f',
                      borderBottom: '1px dashed #dce6e7',
                      paddingBottom: '5px',
                    }}
                  >
                    <span>FRONT · ENTRANCE</span>
                    <span>DRIVER CABIN</span>
                  </div>
                  {seatRows.map((row) => (
                    <div
                      key={row.rowNumber}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr 20px 1fr 1fr',
                        gap: '6px',
                        alignItems: 'center',
                      }}
                    >
                      {row.left.map((seat) => {
                        const isSelected = selectedSeats.includes(seat.code);
                        return (
                          <button
                            key={seat.code}
                            type="button"
                            disabled={!seat.available}
                            aria-label={`Seat ${seat.code} (${seat.side}) ${seat.available ? 'available' : 'booked'}`}
                            aria-pressed={isSelected}
                            className={`seat-button ${seat.available ? 'available' : 'occupied'} ${isSelected ? 'selected' : ''}`}
                            onClick={() => toggleSeat(seat.code)}
                            title={`Seat ${seat.code} · ${seat.side}`}
                          >
                            {seat.code}
                          </button>
                        );
                      })}
                      <div style={{ textAlign: 'center', fontSize: '8px', color: '#9aa8ad' }}>
                        {row.rowNumber}
                      </div>
                      {row.right.map((seat) => {
                        const isSelected = selectedSeats.includes(seat.code);
                        return (
                          <button
                            key={seat.code}
                            type="button"
                            disabled={!seat.available}
                            aria-label={`Seat ${seat.code} (${seat.side}) ${seat.available ? 'available' : 'booked'}`}
                            aria-pressed={isSelected}
                            className={`seat-button ${seat.available ? 'available' : 'occupied'} ${isSelected ? 'selected' : ''}`}
                            onClick={() => toggleSeat(seat.code)}
                            title={`Seat ${seat.code} · ${seat.side}`}
                          >
                            {seat.code}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <Ticket size={20} />
                  <strong>Select an active trip to inspect seats</strong>
                  <span>Choose a route/trip above to view available demonstration seats.</span>
                </div>
              )}

              <div className="seat-legend" style={{ marginTop: '7px' }}>
                <span><i className="seat-free" /> Available</span>
                <span><i className="seat-taken" /> Booked (locked)</span>
                <span><i className="seat-chosen" /> Selected ({selectedSeats.join(', ') || 'none'})</span>
              </div>
            </div>

            {/* Passenger Details */}
            {selectedSeats.length > 0 && (
              <div style={{ display: 'grid', gap: '8px', marginTop: '4px' }}>
                <div className="seat-grid-heading">
                  <strong>3. Passenger details &amp; concessions</strong>
                  <span>{selectedSeats.length} traveller(s)</span>
                </div>

                {savedPassengers.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <span style={{ fontSize: '8px', color: '#6b7e86', fontWeight: 700 }}>Quick fill saved:</span>
                    {savedPassengers.map((saved) => (
                      <button
                        key={saved._id}
                        type="button"
                        onClick={() => applySavedPassenger(saved)}
                        style={{
                          fontSize: '8px',
                          fontWeight: 700,
                          color: '#0b7f70',
                          background: '#ebf8f4',
                          border: '1px solid #cce9e1',
                          borderRadius: '14px',
                          padding: '3px 9px',
                        }}
                      >
                        + {saved.name} ({saved.concessionType?.replace('_', ' ') || 'standard'})
                      </button>
                    ))}
                  </div>
                )}

                {selectedSeats.map((seat) => {
                  const detail = passengerDetails[seat] ?? {
                    name: '',
                    age: 28,
                    gender: 'prefer_not_to_say',
                    concessionType: 'none',
                  };
                  return (
                    <div
                      key={`pax-${seat}`}
                      style={{
                        border: '1px solid #e6eeef',
                        borderRadius: '8px',
                        padding: '10px',
                        background: '#fbfdfd',
                        display: 'grid',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '10px', color: '#21404c' }}>Seat {seat}</strong>
                        <span style={{ fontSize: '8px', color: '#788990' }}>Demonstration passenger manifest</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '2fr 80px 1fr 1.3fr', gap: '8px' }}>
                        <label className="form-field">
                          Full name
                          <input
                            type="text"
                            required
                            maxLength={80}
                            placeholder="Passenger name"
                            value={detail.name}
                            onChange={(e) => updatePassengerField(seat, 'name', e.target.value)}
                          />
                        </label>
                        <label className="form-field">
                          Age
                          <input
                            type="number"
                            min={1}
                            max={120}
                            required
                            value={detail.age}
                            onChange={(e) => updatePassengerField(seat, 'age', e.target.value)}
                          />
                        </label>
                        <label className="form-field">
                          Gender
                          <select
                            value={detail.gender}
                            onChange={(e) => updatePassengerField(seat, 'gender', e.target.value)}
                          >
                            <option value="prefer_not_to_say">Prefer not to say</option>
                            <option value="female">Female</option>
                            <option value="male">Male</option>
                            <option value="other">Other</option>
                          </select>
                        </label>
                        <label className="form-field">
                          Concession
                          <select
                            value={detail.concessionType}
                            onChange={(e) => updatePassengerField(seat, 'concessionType', e.target.value)}
                          >
                            {CONCESSION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Fare breakdown */}
            {farePreview && selectedSeats.length > 0 && (
              <div
                style={{
                  border: '1px solid #d5ebe5',
                  borderRadius: '8px',
                  padding: '11px 12px',
                  background: '#f4fbf9',
                  display: 'grid',
                  gap: '5px',
                  fontSize: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#456069' }}>
                  <span>Segment fare ({boardingStop} → {alightingStop}, {farePreview.segmentPercent}% corridor)</span>
                  <strong>₹{farePreview.farePerSeat} × {selectedSeats.length}</strong>
                </div>
                {farePreview.totalDiscount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#17835f' }}>
                    <span>Demo concession discount</span>
                    <strong>-₹{farePreview.totalDiscount}</strong>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderTop: '1px dashed #c2dfd8',
                    paddingTop: '6px',
                    fontSize: '12px',
                    color: '#173644',
                  }}
                >
                  <strong>Total demonstration fare</strong>
                  <strong>₹{farePreview.totalFare}</strong>
                </div>
                <small style={{ fontSize: '8px', color: '#6b8086' }}>
                  Authoritative fare is calculated by the server. Zero real payment is charged.
                </small>
              </div>
            )}

            <button
              type="submit"
              className="button button-primary reservation-submit"
              disabled={submitting || !selectedTripId || selectedSeats.length === 0}
            >
              <CheckCircle2 size={15} />
              {submitting
                ? 'Confirming demo booking...'
                : `Confirm Demo Reservation${farePreview && selectedSeats.length ? ` (₹${farePreview.totalFare})` : ''}`}
              <ArrowRight size={14} />
            </button>
          </form>
        </section>

        {/* Right: Booking history, digital ticket & cancellation */}
        <section className="panel reservation-history">
          <div className="passenger-subhead">
            <strong>Your demonstration bookings</strong>
            <span>{bookings.length} record{bookings.length === 1 ? '' : 's'}</span>
          </div>

          <div className="filter-bar">
            <input
              type="search"
              placeholder="Filter by PNR, route, stop..."
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              style={{ flex: 1, minWidth: '140px' }}
            />
            <select value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked in</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {!isPassengerAuth ? (
            <div className="empty-state">
              <Ticket size={20} />
              <strong>Sign in to view server-persisted bookings</strong>
              <span>
                Use &ldquo;Start Demo Passenger Session&rdquo; above or sign in on your Profile to view your PNR
                tickets and cancel reservations.
              </span>
            </div>
          ) : loadingBookings ? (
            <div className="empty-state"><span>Loading booking history...</span></div>
          ) : filteredBookings.length === 0 ? (
            <div className="empty-state">
              <Ticket size={20} />
              <strong>No matching demonstration bookings</strong>
              <span>Reserve seats on the left to generate a PNR and digital QR ticket.</span>
            </div>
          ) : (
            filteredBookings.map((booking) => (
              <article className="reservation-record" key={booking._id}>
                <div className="reservation-record-top">
                  <div>
                    <span className="selection-kicker">DEMO RESERVATION · NOT AN OFFICIAL PNR</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                      <span className="pnr-badge">{booking.pnr}</span>
                    </div>
                  </div>
                  <span className={`status-pill ${booking.status}`}>{booking.status.replace('_', ' ')}</span>
                </div>

                <strong>{booking.routeId} · {booking.routeName}</strong>
                <span>{booking.boardingStop} → {booking.alightingStop}</span>
                <span>
                  {booking.journeyDate || 'Scheduled'} · {booking.busType} ({booking.busNumber || 'Bus'}) · Seats:{' '}
                  <strong>{(booking.seats ?? []).join(', ')}</strong> · <strong>₹{booking.fareTotal}</strong>
                </span>

                {booking.status === 'cancelled' && (
                  <small style={{ color: '#9c4c3f' }}>
                    Cancelled · Refund status: {booking.refundStatus?.replace(/_/g, ' ')} (₹{booking.refundAmount ?? 0})
                    {booking.cancellationReason ? ` — ${booking.cancellationReason}` : ''}
                  </small>
                )}

                <small>{booking.demoNotice || 'Functional demonstration reservation only; not an official APSRTC ticket or payment.'}</small>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ height: '30px', padding: '0 10px', fontSize: '9px' }}
                    onClick={() => setActiveTicket(booking)}
                  >
                    <QrCode size={13} /> View Digital Ticket &amp; QR
                  </button>

                  {['confirmed', 'checked_in'].includes(booking.status) && cancellingId !== booking._id && (
                    <button
                      type="button"
                      className="reservation-cancel"
                      onClick={() => {
                        setCancellingId(booking._id);
                        setCancelReason('');
                      }}
                    >
                      <Ban size={13} /> Cancel reservation
                    </button>
                  )}
                </div>

                {cancellingId === booking._id && (
                  <div
                    style={{
                      marginTop: '6px',
                      padding: '8px',
                      background: '#fff7f5',
                      border: '1px solid #f0d0ca',
                      borderRadius: '7px',
                      display: 'grid',
                      gap: '6px',
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Optional cancellation reason..."
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      style={{
                        height: '30px',
                        border: '1px solid #e4ceca',
                        borderRadius: '6px',
                        padding: '0 8px',
                        fontSize: '9px',
                      }}
                    />
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="button button-danger"
                        style={{ height: '28px', padding: '0 10px', fontSize: '9px' }}
                        onClick={() => handleConfirmCancel(booking._id)}
                      >
                        Confirm Cancel &amp; Demo Refund
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ height: '28px', padding: '0 10px', fontSize: '9px' }}
                        onClick={() => setCancellingId('')}
                      >
                        Keep booking
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </section>
      </div>

      {/* Digital Demonstration Ticket Modal */}
      {activeTicket && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Digital demonstration ticket">
          <div className="modal-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <span className="selection-kicker">DIGITAL DEMONSTRATION TICKET</span>
                <h2 style={{ margin: '3px 0 0', font: '700 16px Manrope, sans-serif', color: '#173644' }}>
                  {activeTicket.pnr}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close ticket modal"
                onClick={() => setActiveTicket(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="inline-alert warning" style={{ marginBottom: '12px', fontSize: '9px' }}>
              <Info size={15} />
              <span>
                <strong>Functional Demonstration Reservation Only:</strong> Not an official APSRTC ticket,
                boarding authority, or payment receipt.
              </span>
            </div>

            <div className="digital-ticket">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span className="pnr-badge">{activeTicket.pnr}</span>
                <span className={`status-pill ${activeTicket.status}`}>{activeTicket.status.replace('_', ' ')}</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '14px', alignItems: 'center' }}>
                <div style={{ display: 'grid', gap: '5px', fontSize: '10px', color: '#274652' }}>
                  <div>
                    <small style={{ display: 'block', fontSize: '8px', color: '#70848a' }}>SERVICE &amp; ROUTE</small>
                    <strong>{activeTicket.routeId} · {activeTicket.routeName}</strong>
                  </div>
                  <div>
                    <small style={{ display: 'block', fontSize: '8px', color: '#70848a' }}>BOARDING → ALIGHTING</small>
                    <strong>{activeTicket.boardingStop} → {activeTicket.alightingStop}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                    <div>
                      <small style={{ display: 'block', fontSize: '8px', color: '#70848a' }}>DATE</small>
                      <strong>{activeTicket.journeyDate || 'Scheduled'}</strong>
                    </div>
                    <div>
                      <small style={{ display: 'block', fontSize: '8px', color: '#70848a' }}>BUS &amp; CLASS</small>
                      <strong>{activeTicket.busNumber || activeTicket.busId} · {activeTicket.busType}</strong>
                    </div>
                    <div>
                      <small style={{ display: 'block', fontSize: '8px', color: '#70848a' }}>SEATS</small>
                      <strong>{(activeTicket.seats ?? []).join(', ')}</strong>
                    </div>
                  </div>
                </div>

                <div className="qr-box">
                  <DemoQrSvg payload={activeTicket.qrPayload} pnr={activeTicket.pnr} />
                  <small style={{ fontSize: '7px', color: '#6b7e86', marginTop: '4px' }}>DEMO VERIFY QR</small>
                </div>
              </div>

              {Array.isArray(activeTicket.passengers) && activeTicket.passengers.length > 0 && (
                <div style={{ borderTop: '1px dashed #b9ded7', paddingTop: '8px' }}>
                  <small style={{ display: 'block', fontSize: '8px', color: '#6b7e86', marginBottom: '4px' }}>
                    PASSENGER MANIFEST
                  </small>
                  <div style={{ display: 'grid', gap: '4px' }}>
                    {activeTicket.passengers.map((pax) => (
                      <div
                        key={`${activeTicket._id}-${pax.seat}`}
                        style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#2b4954' }}
                      >
                        <span>
                          <strong>{pax.seat}</strong> · {pax.name} ({pax.age}y, {pax.gender?.replace(/_/g, ' ')})
                        </span>
                        <span>{pax.concessionType && pax.concessionType !== 'none' ? pax.concessionType.replace(/_/g, ' ') : 'Standard'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                style={{
                  borderTop: '1px dashed #b9ded7',
                  paddingTop: '8px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: '10px',
                }}
              >
                <span>
                  Demo Fare Total: <strong>₹{activeTicket.fareTotal}</strong> (₹{activeTicket.farePerSeat}/seat base)
                </span>
                {activeTicket.status === 'cancelled' && (
                  <span style={{ color: '#9c3e32' }}>
                    Refund: <strong>{activeTicket.refundStatus?.replace(/_/g, ' ')} (₹{activeTicket.refundAmount})</strong>
                  </span>
                )}
              </div>

              <div style={{ fontSize: '8px', color: '#6c8087', wordBreak: 'break-all' }}>
                QR Payload: <code>{activeTicket.qrPayload}</code>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => handleCopy(activeTicket.pnr, 'pnr')}
              >
                <Copy size={13} /> {copiedText === 'pnr' ? 'PNR Copied' : 'Copy PNR'}
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => window.print()}
              >
                <Printer size={13} /> Print Ticket
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setActiveTicket(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

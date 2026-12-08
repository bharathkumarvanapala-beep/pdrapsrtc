import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  BusFront,
  CheckCircle2,
  ClipboardList,
  HelpCircle,
  LifeBuoy,
  LocateFixed,
  LogIn,
  Package,
  Phone,
  RefreshCw,
  Route,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { describeFreshness, describeGpsSource } from '../../components/MapShell.jsx';
import {
  createAssistanceRequest,
  createDemoSession,
  createLostProperty,
  createSosAlert,
  fetchAssistanceRequests,
  fetchAuthStatus,
  fetchGpsFleet,
  fetchLostProperty,
  fetchPaderuNetwork,
  fetchStops,
  onAuthChange,
  readActiveToken,
} from '../../lib/api.js';

const FAQS = [
  {
    q: 'How do I request wheelchair or elderly boarding assistance?',
    a: 'Use the Assistance Request tab here or in Follow My Journey. Authenticated requests are routed to the crew operations queue for the selected route/bus.',
  },
  {
    q: 'What is the luggage allowance on APSRTC buses?',
    a: 'Standard personal baggage up to ~50 kg is generally carried under APSRTC passenger baggage rules; bulky commercial goods are subject to luggage/parcel tariff rules. Confirm exact limits at the depot counter.',
  },
  {
    q: 'Are Paderu ghat timings and fares shown here official?',
    a: 'Depot phone numbers and corridors come from published public references, while aggregator-observed fares/windows are explicitly marked indicative. Always confirm day-of-travel departures with Paderu Depot (9491016325) or Helpline 149.',
  },
  {
    q: 'What should I do if I left an item on a bus?',
    a: 'Submit a Lost & Found report immediately with the route code, bus number, and item summary, and also contact the destination depot enquiry desk.',
  },
];

const TROUBLESHOOTING_PLAYBOOKS = [
  {
    title: 'Bus has not arrived / delayed',
    detail: 'Ask AI to check live GPS freshness, alternate routes, and depot enquiry numbers.',
    prompt: 'My bus has not arrived at the stop. Check live tracking status and alternatives.',
    actionLabel: 'Live GPS Map',
    actionTo: '/passenger/tracking',
  },
  {
    title: 'Bus breakdown or stalled',
    detail: 'Get immediate alternate corridor guidance and official helpline contacts.',
    prompt: 'My bus had a breakdown. What alternate buses or helpline should I use?',
    actionLabel: 'Find Alternate Bus',
    actionTo: '/passenger/routes',
  },
  {
    title: 'Missed connecting bus',
    detail: 'Find next hub transfers from Visakhapatnam or Narsipatnam.',
    prompt: 'I missed my connecting bus. Help me find the next connecting route.',
    actionLabel: 'Search Transfers',
    actionTo: '/passenger/routes',
  },
  {
    title: 'Ticket / OPRS payment issue',
    detail: 'Verify official apsrtconline.in refund timelines vs local demo reservations.',
    prompt: 'My OPRS bus ticket payment failed or needs cancellation refund help.',
    actionLabel: 'Demo Reservations',
    actionTo: '/passenger/reservations',
  },
  {
    title: 'Crew / service complaint',
    detail: 'Review complaint checklist or submit a tracked grievance with photo evidence.',
    prompt: 'I want to report a driver or conductor service issue.',
    actionLabel: 'File Complaint',
    actionTo: '/passenger/complaints',
  },
];

function gpsBadgeClass(status) {
  if (status === 'live') return 'gps-live';
  if (status === 'aging') return 'gps-aging';
  if (status === 'stale') return 'gps-stale';
  if (status === 'unavailable') return 'gps-unavailable';
  return 'gps-simulated';
}

export default function JourneyAssistance() {
  const [tab, setTab] = useState('request');
  const [token, setToken] = useState(() => readActiveToken('passenger'));
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [buses, setBuses] = useState([]);
  const [stops, setStops] = useState([]);
  const [paderu, setPaderu] = useState(null);

  const [assistList, setAssistList] = useState([]);
  const [lostList, setLostList] = useState([]);

  const [assistForm, setAssistForm] = useState({ category: 'boarding_help', busId: '', stopCode: '', description: '' });
  const [lostForm, setLostForm] = useState({ itemSummary: '', routeCode: '', busId: '', contactInfo: '', description: '' });
  const [sosForm, setSosForm] = useState({ busId: '', message: '', confirmEmergency: false, customLocation: null });

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    return onAuthChange(() => setToken(readActiveToken('passenger')));
  }, []);

  useEffect(() => {
    Promise.all([
      fetchGpsFleet().catch(() => ({ data: [] })),
      fetchStops().catch(() => ({ data: [] })),
      fetchPaderuNetwork().catch(() => null),
      fetchAuthStatus().catch(() => ({ data: { demoAuthEnabled: false } })),
    ]).then(([fleetRes, stopRes, paderuRes, authStatusRes]) => {
      setBuses(fleetRes.data ?? []);
      setStops(stopRes.data ?? []);
      setPaderu(paderuRes?.data ?? paderuRes ?? null);
      setDemoAuthEnabled(Boolean(authStatusRes?.data?.demoAuthEnabled));
    });
  }, []);

  const loadRecords = useCallback(async () => {
    if (!token) {
      setAssistList([]);
      setLostList([]);
      return;
    }
    setLoading(true);
    try {
      const [assistRes, lostRes] = await Promise.all([
        fetchAssistanceRequests({}, token).catch(() => ({ data: [] })),
        fetchLostProperty({}, token).catch(() => ({ data: [] })),
      ]);
      setAssistList(assistRes?.data ?? []);
      setLostList(lostRes?.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const activeBusForTab = useMemo(() => {
    const id = tab === 'request' ? assistForm.busId : tab === 'lost-found' ? lostForm.busId : sosForm.busId;
    return buses.find((b) => String(b._id) === String(id)) ?? null;
  }, [buses, tab, assistForm.busId, lostForm.busId, sosForm.busId]);

  const aiLinkForContext = useMemo(() => {
    const q = new URLSearchParams();
    if (tab === 'lost-found') {
      q.set('prompt', lostForm.itemSummary ? `I lost ${lostForm.itemSummary} on route ${lostForm.routeCode || 'APSRTC'}` : 'How do I recover lost luggage on APSRTC?');
    } else if (tab === 'sos') {
      q.set('prompt', 'Emergency safety help and official APSRTC helpline numbers');
    } else if (tab === 'request') {
      q.set('prompt', `I need ${assistForm.category.replaceAll('_', ' ')} assistance for my bus journey`);
    } else {
      q.set('prompt', 'APSRTC luggage allowance, Paderu depot contacts, and passenger rules');
    }
    if (activeBusForTab?._id) q.set('busId', activeBusForTab._id);
    if (activeBusForTab?.routeId || lostForm.routeCode) q.set('routeCode', activeBusForTab?.routeId || lostForm.routeCode);
    if (assistForm.stopCode) q.set('stopCode', assistForm.stopCode);
    return `/passenger/assistant?${q.toString()}`;
  }, [tab, lostForm.itemSummary, lostForm.routeCode, assistForm.category, assistForm.stopCode, activeBusForTab]);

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

  function attachBrowserLocationForSos() {
    setError('');
    if (!navigator.geolocation) {
      setError('Geolocation is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSosForm((f) => ({ ...f, customLocation: { lat: pos.coords.latitude, lng: pos.coords.longitude } }));
        setNotice('Current browser location attached to SOS form.');
      },
      () => setError('Could not read browser location. You can still submit SOS without coordinates.'),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  async function submitAssistance(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await createAssistanceRequest(assistForm, token);
      setNotice(`Assistance request submitted (${res?.data?.reference ?? 'SAVED'}). Crew can acknowledge it in Crew Operations.`);
      setAssistForm({ category: 'boarding_help', busId: '', stopCode: '', description: '' });
      await loadRecords();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitLostProperty(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await createLostProperty(lostForm, token);
      setNotice(`Lost & Found report logged (${res?.data?.reference ?? 'SAVED'}).`);
      setLostForm({ itemSummary: '', routeCode: '', busId: '', contactInfo: '', description: '' });
      await loadRecords();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitSos(event) {
    event.preventDefault();
    if (!sosForm.confirmEmergency) {
      setError('Confirm the SOS checkbox before triggering an alert.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const selectedBus = buses.find((b) => b._id === sosForm.busId);
      const location = sosForm.customLocation
        ? sosForm.customLocation
        : selectedBus?.location && selectedBus.trackingStatus !== 'unavailable'
          ? { lat: selectedBus.location.lat, lng: selectedBus.location.lng }
          : undefined;
      const res = await createSosAlert(
        {
          busId: sosForm.busId,
          routeCode: selectedBus?.routeId ?? '',
          location,
          message: sosForm.message.trim() || 'Passenger emergency SOS triggered from Journey Assistance.',
          severity: 'critical',
        },
        token,
      );
      setNotice(`SOS Alert recorded (${res?.data?.reference ?? 'SOS'}). Operations & Crew notified in demo mode. For real emergencies call 112.`);
      setSosForm({ busId: '', message: '', confirmEmergency: false, customLocation: null });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const depot = paderu?.depot;

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />PASSENGER CARE &amp; TROUBLESHOOTING</div>
          <h1>Journey assistance, lost &amp; found, and SOS</h1>
          <p>Request boarding support, log lost items, run guided troubleshooting, or connect to AI &amp; live tracking.</p>
        </div>
        <div className="heading-actions">
          <Link className="button button-secondary" to="/passenger/complaints">
            <ClipboardList size={14} /> File Complaint
          </Link>
          <Link className="button button-primary" to={aiLinkForContext}>
            <Bot size={15} /> Ask AI Assistant <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      <div className="assistance-tabs" role="tablist" aria-label="Assistance sections">
        <button type="button" role="tab" aria-selected={tab === 'request'} className={`portal-tab-btn ${tab === 'request' ? 'active' : ''}`} onClick={() => setTab('request')}>
          <LifeBuoy size={14} /> Boarding &amp; Accessibility
        </button>
        <button type="button" role="tab" aria-selected={tab === 'lost-found'} className={`portal-tab-btn ${tab === 'lost-found' ? 'active' : ''}`} onClick={() => setTab('lost-found')}>
          <Package size={14} /> Lost &amp; Found
        </button>
        <button type="button" role="tab" aria-selected={tab === 'sos'} className={`portal-tab-btn ${tab === 'sos' ? 'active' : ''}`} onClick={() => setTab('sos')}>
          <ShieldAlert size={14} /> Emergency SOS
        </button>
        <button type="button" role="tab" aria-selected={tab === 'info'} className={`portal-tab-btn ${tab === 'info' ? 'active' : ''}`} onClick={() => setTab('info')}>
          <HelpCircle size={14} /> Troubleshooting, FAQ &amp; Depots
        </button>
      </div>

      {activeBusForTab && (
        <div className="assistance-bus-strip panel">
          <div>
            <strong>Selected bus: {activeBusForTab.busNumber} ({activeBusForTab.routeId})</strong>
            <span>
              <span className={`gps-badge ${gpsBadgeClass(activeBusForTab.trackingStatus ?? 'simulated')}`}>
                {describeFreshness(activeBusForTab.trackingStatus ?? 'simulated')}
              </span>{' '}
              {describeGpsSource(activeBusForTab.gpsSource)} · ETA {activeBusForTab.etaMinutes != null ? `~${activeBusForTab.etaMinutes} min` : '—'}
            </span>
          </div>
          <div className="selection-card-actions">
            <Link className="button button-secondary" to={`/passenger/tracking?busId=${encodeURIComponent(activeBusForTab._id)}`}>
              <BusFront size={14} /> Live Tracking
            </Link>
            <Link className="button button-secondary" to={aiLinkForContext}>
              <Bot size={14} /> Troubleshoot in AI
            </Link>
          </div>
        </div>
      )}

      {!token && tab !== 'info' && (
        <div className="login-callout">
          <div>
            <strong>Sign in to submit and track assistance, lost property, or SOS requests</strong>
            <span>Use your passenger account or quick demo sign-in. Official phone helplines and AI troubleshooting need no sign-in.</span>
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
      {notice && <div className="inline-alert success"><CheckCircle2 size={15} /><span>{notice}</span></div>}

      {tab === 'request' && (
        <div className="assistance-grid">
          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong><LifeBuoy size={15} /> Request passenger assistance</strong>
              <span>Accessibility · Elderly · Medical · Luggage</span>
            </div>
            <form className="complaint-form" onSubmit={submitAssistance}>
              <label className="form-field">
                Assistance type
                <select value={assistForm.category} onChange={(e) => setAssistForm((f) => ({ ...f, category: e.target.value }))}>
                  <option value="boarding_help">Boarding help</option>
                  <option value="wheelchair">Wheelchair / mobility support</option>
                  <option value="elderly">Senior citizen assistance</option>
                  <option value="luggage">Heavy luggage support</option>
                  <option value="medical">Medical need</option>
                  <option value="other">Other assistance</option>
                </select>
              </label>
              <div className="auth-row">
                <label className="form-field">
                  Bus (optional)
                  <select value={assistForm.busId} onChange={(e) => setAssistForm((f) => ({ ...f, busId: e.target.value }))}>
                    <option value="">Select bus</option>
                    {buses.map((b) => <option key={b._id} value={b._id}>{b.busNumber} · {b.routeId} ({describeFreshness(b.trackingStatus ?? 'simulated')})</option>)}
                  </select>
                </label>
                <label className="form-field">
                  Boarding stop (optional)
                  <select value={assistForm.stopCode} onChange={(e) => setAssistForm((f) => ({ ...f, stopCode: e.target.value }))}>
                    <option value="">Select stop</option>
                    {stops.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.city})</option>)}
                  </select>
                </label>
              </div>
              <label className="form-field">
                Details for conductor / station staff
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={assistForm.description}
                  onChange={(e) => setAssistForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Describe what support is needed and where you will board…"
                />
              </label>
              <button type="submit" className="button button-primary" disabled={!token || busy}>
                <Send size={14} /> {busy ? 'Sending…' : 'Send assistance request'}
              </button>
            </form>
          </section>

          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong>My assistance requests ({assistList.length})</strong>
              {token && (
                <button type="button" className="icon-button" onClick={() => void loadRecords()} aria-label="Refresh requests">
                  <RefreshCw size={14} />
                </button>
              )}
            </div>
            {loading && <div className="loading-row">Loading assistance records…</div>}
            {!loading && assistList.length === 0 ? (
              <div className="empty-state">
                <LifeBuoy size={20} />
                <strong>No assistance requests yet</strong>
                <span>Requests you submit will appear here with crew acknowledgements.</span>
              </div>
            ) : (
              <div className="complaint-list">
                {assistList.map((item) => (
                  <article className="complaint-card" key={item._id ?? item.reference}>
                    <div className="complaint-card-head">
                      <div>
                        <span className="selection-kicker">{item.reference} · {item.category?.replaceAll('_', ' ').toUpperCase()}</span>
                        <h3>{item.stopCode ? `Stop ${item.stopCode}` : 'Journey assistance'}</h3>
                      </div>
                      <span className={`status-pill ${item.status === 'resolved' ? 'on-time' : item.status === 'open' ? 'delayed' : 'monitoring'}`}>
                        <i />{item.status}
                      </span>
                    </div>
                    <p>{item.description}</p>
                    {item.crewNotes && <div className="admin-reply-box"><strong>Crew note</strong><p>{item.crewNotes}</p></div>}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'lost-found' && (
        <div className="assistance-grid">
          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong><Package size={15} /> Report lost property</strong>
              <span>Shared with Crew &amp; Depots</span>
            </div>
            <form className="complaint-form" onSubmit={submitLostProperty}>
              <label className="form-field">
                Item summary
                <input required maxLength={150} value={lostForm.itemSummary} onChange={(e) => setLostForm((f) => ({ ...f, itemSummary: e.target.value }))} placeholder="e.g. Black laptop backpack" />
              </label>
              <div className="auth-row">
                <label className="form-field">
                  Bus (optional)
                  <select value={lostForm.busId} onChange={(e) => {
                    const selected = buses.find((b) => b._id === e.target.value);
                    setLostForm((f) => ({ ...f, busId: e.target.value, routeCode: selected?.routeId || f.routeCode }));
                  }}>
                    <option value="">Select bus</option>
                    {buses.map((b) => <option key={b._id} value={b._id}>{b.busNumber} · {b.routeId}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  Route code (optional)
                  <input value={lostForm.routeCode} onChange={(e) => setLostForm((f) => ({ ...f, routeCode: e.target.value }))} placeholder="e.g. PDR-VSK-01" />
                </label>
              </div>
              <label className="form-field">
                Contact phone or email
                <input value={lostForm.contactInfo} onChange={(e) => setLostForm((f) => ({ ...f, contactInfo: e.target.value }))} placeholder="How depot staff can reach you" maxLength={200} />
              </label>
              <label className="form-field">
                Description &amp; seat / boarding details
                <textarea required rows={3} maxLength={1500} value={lostForm.description} onChange={(e) => setLostForm((f) => ({ ...f, description: e.target.value }))} placeholder="Color, contents, seat number, where you alighted…" />
              </label>
              <button type="submit" className="button button-primary" disabled={!token || busy}>
                <Send size={14} /> {busy ? 'Logging…' : 'Submit lost item report'}
              </button>
            </form>
          </section>

          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong>Lost &amp; found register ({lostList.length})</strong>
              <span>Demo &amp; crew-found items</span>
            </div>
            {!lostList.length ? (
              <div className="empty-state">
                <Package size={20} />
                <strong>No lost property entries</strong>
                <span>Items logged by passengers or found by crew appear here.</span>
              </div>
            ) : (
              <div className="complaint-list">
                {lostList.map((item) => (
                  <article className="complaint-card" key={item._id ?? item.reference}>
                    <div className="complaint-card-head">
                      <div>
                        <span className="selection-kicker">{item.reference} · {item.reportedByRole?.toUpperCase()}</span>
                        <h3>{item.itemSummary}</h3>
                      </div>
                      <span className={`status-pill ${item.status === 'claimed' || item.status === 'closed' ? 'on-time' : item.status === 'reported' ? 'delayed' : 'monitoring'}`}>
                        <i />{item.status?.replaceAll('_', ' ')}
                      </span>
                    </div>
                    <p>{item.description}</p>
                    <div className="complaint-meta">
                      {item.routeCode && <span>Route: {item.routeCode}</span>}
                      {item.contactInfo && <span>Contact: {item.contactInfo}</span>}
                    </div>
                    {item.claimNotes && <div className="admin-reply-box"><strong>Depot / crew update</strong><p>{item.claimNotes}</p></div>}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'sos' && (
        <div className="assistance-grid">
          <section className="panel sos-card">
            <div className="passenger-subhead">
              <strong><AlertTriangle size={15} /> Emergency SOS Alert (Demo)</strong>
              <span>Dispatches to Admin &amp; Crew</span>
            </div>
            <div className="inline-alert warning">
              <Phone size={15} />
              <span>For real life-threatening emergencies in Andhra Pradesh, immediately call <strong>112</strong> (Emergency), <strong>108</strong> (Ambulance), or APSRTC <strong>149</strong>.</span>
            </div>
            <form className="complaint-form" onSubmit={submitSos}>
              <label className="form-field">
                Bus / service (if aboard)
                <select value={sosForm.busId} onChange={(e) => setSosForm((f) => ({ ...f, busId: e.target.value }))}>
                  <option value="">Not aboard / unknown</option>
                  {buses.map((b) => <option key={b._id} value={b._id}>{b.busNumber} · {b.routeId} ({b.routeName})</option>)}
                </select>
              </label>
              <div className="selection-card-actions">
                <button type="button" className="button button-secondary" onClick={attachBrowserLocationForSos}>
                  <LocateFixed size={14} /> {sosForm.customLocation ? 'Location attached' : 'Attach my browser location'}
                </button>
                {sosForm.customLocation && (
                  <small className="muted-copy">
                    Coords: {sosForm.customLocation.lat.toFixed(4)}, {sosForm.customLocation.lng.toFixed(4)}
                  </small>
                )}
              </div>
              <label className="form-field">
                Emergency details
                <textarea required rows={3} maxLength={1000} value={sosForm.message} onChange={(e) => setSosForm((f) => ({ ...f, message: e.target.value }))} placeholder="Describe the emergency, stop location, or medical/safety need…" />
              </label>
              <label className="toggle-row">
                <input type="checkbox" checked={sosForm.confirmEmergency} onChange={(e) => setSosForm((f) => ({ ...f, confirmEmergency: e.target.checked }))} />
                <span>I confirm I want to send a demonstration SOS alert to Operations Control.</span>
              </label>
              <button type="submit" className="button button-danger" disabled={!token || busy}>
                <ShieldAlert size={14} /> {busy ? 'Dispatching SOS…' : 'Send Demo SOS Alert'}
              </button>
            </form>
          </section>

          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong>Official Helpline &amp; Paderu Enquiry</strong>
              <span>24x7 Contacts</span>
            </div>
            <div className="contact-grid">
              <div className="contact-tile">
                <strong>APSRTC Central Helpline</strong>
                <span>149 / 0866-2570005</span>
                <small>Official statewide passenger enquiry</small>
              </div>
              <div className="contact-tile">
                <strong>Paderu Bus Station Enquiry</strong>
                <span>{depot?.enquiryPhones?.join(' / ') || '9491016325 / 8332085505'}</span>
                <small>DM: {depot?.managerPhone || '9440628092'}</small>
              </div>
              <div className="contact-tile">
                <strong>Emergency Police / Ambulance</strong>
                <span>112 / 100 / 108</span>
                <small>Dial directly from your phone</small>
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === 'info' && (
        <div className="assistance-info-stack">
          <section className="panel profile-card">
            <div className="passenger-subhead">
              <strong><Sparkles size={15} /> Guided Issue Troubleshooting</strong>
              <span>Connects AI Assistant, Journey Planner &amp; Live Tracking</span>
            </div>
            <div className="playbook-grid">
              {TROUBLESHOOTING_PLAYBOOKS.map((item) => (
                <article className="playbook-card" key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.detail}</p>
                  <div className="selection-card-actions">
                    <Link className="button button-primary" to={`/passenger/assistant?prompt=${encodeURIComponent(item.prompt)}`}>
                      <Bot size={13} /> Ask AI
                    </Link>
                    <Link className="button button-secondary" to={item.actionTo}>
                      <Route size={13} /> {item.actionLabel}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <div className="assistance-grid">
            <section className="panel profile-card">
              <div className="passenger-subhead">
                <strong>Frequently asked questions</strong>
                <span>Luggage, Accessibility &amp; Paderu Info</span>
              </div>
              <div className="faq-list">
                {FAQS.map((item) => (
                  <article className="faq-item" key={item.q}>
                    <h3>{item.q}</h3>
                    <p>{item.a}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="panel profile-card">
              <div className="passenger-subhead">
                <strong>Depot &amp; Regional Enquiry Directory</strong>
                <span>Publicly published contacts</span>
              </div>
              <div className="contact-grid">
                <div className="contact-tile">
                  <strong>{depot?.name || 'Paderu Depot'}</strong>
                  <span>{depot?.enquiryPhones?.join(' · ') || '9491016325 · 8332085505'}</span>
                  <small>{depot?.email || 'dmpdr@apsrtc.ap.gov.in'} · DM {depot?.managerPhone || '9440628092'}</small>
                </div>
                {(depot?.nearbyStationEnquiries ?? [
                  { station: 'Visakhapatnam', phone: '0891-2588170 / 9959225602' },
                  { station: 'Anakapalle', phone: '9642222238' },
                  { station: 'Madugula', phone: '7799082143' },
                  { station: 'Sileru', phone: '9440363760' },
                  { station: 'Koyyuru', phone: '8500797460' },
                ]).map((entry) => (
                  <div className="contact-tile" key={entry.station}>
                    <strong>{entry.station} Enquiry</strong>
                    <span>{entry.phone}</span>
                  </div>
                ))}
              </div>

              <div className="module-note">
                <Sparkles size={15} />
                <span>Need personalized guidance or to file a service complaint? Open <Link to={aiLinkForContext}>AI Travel Assistant</Link> or <Link to="/passenger/complaints">Complaints</Link>.</span>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

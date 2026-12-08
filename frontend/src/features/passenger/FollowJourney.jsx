import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  BusFront,
  CheckCircle2,
  Clock3,
  Copy,
  History,
  LifeBuoy,
  MapPin,
  Navigation,
  Phone,
  Radio,
  Repeat2,
  Send,
  Share2,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import MapShell, { describeFreshness, describeGpsSource } from '../../components/MapShell.jsx';
import {
  createAssistanceRequest,
  createDemoSession,
  createSosAlert,
  fetchAuthStatus,
  fetchBusGpsHistory,
  fetchGpsBus,
  fetchGpsFleet,
  fetchPassengerMe,
  fetchStops,
  onAuthChange,
  readActiveToken,
  updatePassengerMe,
} from '../../lib/api.js';
import { getDemoSocket, subscribeBus, subscribeRoute } from '../../lib/socket.js';
import { routeProgressPercent } from './passengerUtils.js';

function getPlan() {
  try {
    return JSON.parse(localStorage.getItem('apsrtc.passenger.follow') || 'null');
  } catch {
    return null;
  }
}

function getTrustedContact() {
  try {
    return JSON.parse(localStorage.getItem('apsrtc.passenger.trustedContact') || 'null') ?? { name: '', contact: '' };
  } catch {
    return { name: '', contact: '' };
  }
}

function freshnessPillClass(status) {
  if (status === 'live') return 'resolved';
  if (status === 'aging') return 'delayed';
  if (status === 'stale' || status === 'unavailable') return 'open';
  return 'monitoring';
}

export default function FollowJourney() {
  const [plan, setPlan] = useState(getPlan);
  const [fleet, setFleet] = useState([]);
  const [stops, setStops] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('connecting');
  const [lastUpdate, setLastUpdate] = useState(null);
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [notice, setNotice] = useState('');

  const [shareOpen, setShareOpen] = useState(false);
  const [trustedContact, setTrustedContact] = useState(getTrustedContact);
  const [trustedStatus, setTrustedStatus] = useState('');

  const [hasPassengerAuth, setHasPassengerAuth] = useState(() => Boolean(readActiveToken('passenger')));
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [sosMessage, setSosMessage] = useState('');
  const [sosBusy, setSosBusy] = useState(false);
  const [assistCategory, setAssistCategory] = useState('boarding_help');
  const [assistDesc, setAssistDesc] = useState('');
  const [assistBusy, setAssistBusy] = useState(false);

  useEffect(() => onAuthChange(() => setHasPassengerAuth(Boolean(readActiveToken('passenger')))), []);

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => setDemoAuthEnabled(Boolean(res?.data?.demoAuthEnabled)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!hasPassengerAuth) return;
    fetchPassengerMe(readActiveToken('passenger'))
      .then((res) => {
        const passenger = res?.data?.passenger;
        if (!passenger) return;
        if (passenger.trustedContact?.name || passenger.trustedContact?.contact) {
          const nextContact = {
            name: passenger.trustedContact.name || '',
            contact: passenger.trustedContact.contact || '',
          };
          setTrustedContact(nextContact);
          localStorage.setItem('apsrtc.passenger.trustedContact', JSON.stringify(nextContact));
        }
        if (passenger.activeFollowPlan?.segments?.length) {
          setPlan((current) => current ?? passenger.activeFollowPlan);
          localStorage.setItem('apsrtc.passenger.follow', JSON.stringify(passenger.activeFollowPlan));
        }
      })
      .catch(() => {});
  }, [hasPassengerAuth]);

  const activeSegmentIndex = Number(plan?.activeSegmentIndex ?? 0);
  const segment = plan?.segments?.[activeSegmentIndex] ?? plan?.segments?.[0];
  const route = segment?.route;

  const activeBusId = useMemo(() => {
    if (segment?.activeBus?.busId) return segment.activeBus.busId;
    if (plan?.busId && activeSegmentIndex === 0) return plan.busId;
    const match = fleet.find((item) => item.routeId === route?.code && ['active', 'delayed'].includes(item.status));
    return match?._id ?? plan?.busId ?? '';
  }, [segment, plan?.busId, activeSegmentIndex, fleet, route?.code]);

  const bus = useMemo(() => fleet.find((item) => String(item._id) === String(activeBusId)), [fleet, activeBusId]);
  const progress = routeProgressPercent(bus, route);

  const trackingStatus = bus?.trackingStatus ?? (bus?.gpsSource === 'simulated' ? 'simulated' : 'unavailable');
  const isUnavailable = trackingStatus === 'unavailable';
  const gpsSource = bus?.gpsSource ?? segment?.activeBus?.gpsSource ?? 'simulated';
  const sourceLabel = describeGpsSource(gpsSource);
  const freshnessLabel = describeFreshness(trackingStatus);

  const segmentStops = useMemo(() => {
    if (!stops.length || !route?.code) return [];
    const legStopNames = new Set((segment?.stops ?? []).map((name) => String(name).toLowerCase().trim()));
    return stops.filter(
      (stop) => stop.routeCodes?.includes(route.code) || legStopNames.has(String(stop.name ?? '').toLowerCase().trim()),
    );
  }, [stops, route?.code, segment?.stops]);

  const polylines = useMemo(() => {
    if (!plan?.segments?.length) return [];
    const lines = plan.segments
      .map((seg, idx) => ({
        id: `leg-${idx}-${seg.route?.code ?? idx}`,
        positions: (seg.route?.roadPath ?? seg.route?.path ?? []).map((pt) => [pt.lat, pt.lng]),
        color: idx === activeSegmentIndex ? '#0d9584' : '#3478d4',
        weight: idx === activeSegmentIndex ? 5 : 3,
        opacity: idx === activeSegmentIndex ? 0.9 : 0.55,
        dashArray: idx === activeSegmentIndex ? undefined : '7 6',
        label: `Leg ${idx + 1}: ${seg.route?.name ?? seg.route?.code ?? 'Route'}`,
      }))
      .filter((line) => line.positions.length > 1);

    if (history.length >= 2 && !isUnavailable) {
      const trailPositions = [...history]
        .reverse()
        .map((pt) => [pt.lat, pt.lng])
        .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
      if (trailPositions.length >= 2) {
        lines.push({
          id: `follow-trail-${activeBusId}`,
          positions: trailPositions,
          color: '#2563eb',
          weight: 4,
          opacity: 0.85,
          dashArray: '4 5',
          label: `GPS breadcrumb trail (${trailPositions.length} fixes)`,
        });
      }
    }
    return lines;
  }, [plan, activeSegmentIndex, history, isUnavailable, activeBusId]);

  const load = useCallback(async () => {
    if (!plan) return;
    try {
      const [fleetPayload, stopsPayload] = await Promise.all([
        fetchGpsFleet(),
        fetchStops().catch(() => ({ data: [] })),
      ]);
      const nextFleet = fleetPayload.data ?? [];
      setFleet(nextFleet);
      setStops(stopsPayload.data ?? []);

      const targetBusId = activeBusId || nextFleet.find((b) => b.routeId === route?.code)?._id;
      if (targetBusId) {
        const [detailPayload, historyPayload] = await Promise.all([
          fetchGpsBus(targetBusId).catch(() => null),
          fetchBusGpsHistory(targetBusId, { limit: 25 }).catch(() => null),
        ]);
        setUpcoming(detailPayload?.data?.upcomingStops ?? []);
        setHistory(historyPayload?.data ?? detailPayload?.data?.recentHistory ?? []);
        if (detailPayload?.data) {
          setFleet((current) =>
            current.map((item) => (String(item._id) === String(targetBusId) ? { ...item, ...detailPayload.data, _id: item._id } : item)),
          );
        }
      } else {
        setUpcoming([]);
        setHistory([]);
      }
      setLastUpdate(new Date());
      setError('');
    } catch (requestError) {
      setError(`${requestError.message}. Start the backend to refresh GPS tracking and stop ETAs.`);
    }
  }, [plan, activeBusId, route?.code]);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const socket = getDemoSocket('passenger');
    const onConnect = () => setConnection('connected');
    const onDisconnect = () => setConnection('disconnected');

    const applyUpdates = (incomingList, generatedAt) => {
      const positions = new Map(incomingList.map((entry) => [String(entry.busId ?? entry._id), entry]));
      setFleet((current) =>
        current.map((item) => {
          const patch = positions.get(String(item._id));
          if (!patch) return item;
          return {
            ...item,
            ...patch,
            _id: item._id,
            gpsSource: patch.gpsSource ?? patch.location?.source ?? item.gpsSource,
            trackingStatus: patch.trackingStatus ?? item.trackingStatus,
          };
        }),
      );
      setLastUpdate(new Date(generatedAt ?? Date.now()));
    };

    const onPositions = (message) => applyUpdates(message?.positions ?? [], message?.generatedAt);
    const onBusLocation = (message) => {
      if (message?.busId || message?._id) applyUpdates([message], message.generatedAt);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('fleet:positions', onPositions);
    socket.on('bus:location', onBusLocation);
    socket.connect();
    if (socket.connected) setConnection('connected');

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('fleet:positions', onPositions);
      socket.off('bus:location', onBusLocation);
    };
  }, []);

  useEffect(() => {
    if (!activeBusId) return undefined;
    return subscribeBus(activeBusId, 'passenger');
  }, [activeBusId]);

  useEffect(() => {
    if (!route?.code) return undefined;
    return subscribeRoute(route.code, 'passenger');
  }, [route?.code]);

  useEffect(() => {
    if (!bus || isUnavailable || permission !== 'granted' || typeof Notification === 'undefined') return;
    const destinationStop = segment?.stops?.at(-1);
    const nextStop = upcoming[0];
    const boardingStop = upcoming.find((stop) => stop.stopName === segment?.stops?.[0]);
    const events = [];
    if (bus.status === 'delayed') events.push(['delay', 'Service delay advisory', `${bus.busNumber} is marked delayed.`]);
    if (boardingStop?.etaMinutes <= 5 && boardingStop?.etaMinutes > 1) {
      events.push(['boarding-approach', 'Bus nearing boarding point', `${bus.busNumber} may reach ${boardingStop.stopName} in ~${boardingStop.etaMinutes} min.`]);
    }
    if (boardingStop?.etaMinutes <= 1) {
      events.push(['boarding-arrival', 'Bus at boarding point', `${bus.busNumber} is estimated near ${boardingStop.stopName}.`]);
    }
    if (progress >= 3) events.push(['journey-started', 'Tracked journey active', `${bus.busNumber} (${sourceLabel}) is moving along its route.`]);
    if (nextStop?.etaMinutes <= 5 && nextStop?.etaMinutes > 1) {
      events.push([`approach-${nextStop.stopCode}`, 'Approaching stop', `${bus.busNumber} may reach ${nextStop.stopName} in ~${nextStop.etaMinutes} min.`]);
    }
    if (destinationStop && nextStop?.stopName === destinationStop && nextStop.etaMinutes <= 10) {
      events.push(['destination-near', 'Destination approaching', `${destinationStop} is ~${nextStop.etaMinutes} min away.`]);
    }
    if (progress >= 99) events.push(['complete', 'Journey leg complete', 'Vehicle reached the route endpoint.']);

    let sent = [];
    try {
      sent = JSON.parse(localStorage.getItem('apsrtc.passenger.notified') || '[]');
    } catch {
      sent = [];
    }
    for (const [key, title, body] of events) {
      if (!sent.includes(key)) {
        new Notification(title, { body, tag: `apsrtc-${key}` });
        sent.push(key);
      }
    }
    localStorage.setItem('apsrtc.passenger.notified', JSON.stringify(sent.slice(-30)));
  }, [bus, isUnavailable, upcoming, progress, permission, segment, sourceLabel]);

  function switchLeg(index) {
    if (!plan?.segments?.[index]) return;
    const targetSeg = plan.segments[index];
    const matchedBus = targetSeg.activeBus?.busId
      ? targetSeg.activeBus
      : fleet.find((item) => item.routeId === targetSeg.route?.code && ['active', 'delayed'].includes(item.status));
    const nextPlan = {
      ...plan,
      activeSegmentIndex: index,
      busId: matchedBus?.busId ?? matchedBus?._id ?? plan.busId,
      busNumber: matchedBus?.busNumber ?? plan.busNumber,
    };
    localStorage.setItem('apsrtc.passenger.follow', JSON.stringify(nextPlan));
    if (readActiveToken('passenger')) {
      void updatePassengerMe({ activeFollowPlan: nextPlan }).catch(() => {});
    }
    setPlan(nextPlan);
    setNotice(`Switched view to Leg ${index + 1}: ${targetSeg.from} → ${targetSeg.to}.`);
  }

  async function enableNotifications() {
    if (typeof Notification === 'undefined') {
      setPermission('unsupported');
      setNotice('This browser does not support notifications. On-screen updates remain active.');
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    setNotice(result === 'granted' ? 'Browser alerts enabled for this journey.' : 'Notifications were not enabled. On-screen updates remain active.');
  }

  function clearPlan() {
    localStorage.removeItem('apsrtc.passenger.follow');
    localStorage.removeItem('apsrtc.passenger.notified');
    if (readActiveToken('passenger')) {
      void updatePassengerMe({ activeFollowPlan: null }).catch(() => {});
    }
    setPlan(null);
    setNotice('Saved follow state cleared.');
  }

  const shareSummaryText = useMemo(() => {
    if (!plan || !segment) return '';
    const vehicle = bus?.busNumber ?? plan.busNumber ?? 'Unassigned bus';
    const reg = bus?.registrationNumber ? ` (${bus.registrationNumber})` : '';
    const nextStopText = !isUnavailable && upcoming[0]
      ? `Next stop: ${upcoming[0].stopName} (~${upcoming[0].etaMinutes} min)`
      : 'Next stop ETA unavailable';
    const etaText = !isUnavailable && bus?.etaMinutes != null ? `~${bus.etaMinutes} min` : 'unavailable';
    const coords = !isUnavailable && bus?.location
      ? `${bus.location.lat.toFixed(4)}, ${bus.location.lng.toFixed(4)}`
      : 'unavailable';
    return [
      `APSRTC Smart Track · Journey Update (${sourceLabel} · ${freshnessLabel})`,
      `Itinerary: ${plan.origin} → ${plan.destination} (Leg ${activeSegmentIndex + 1}/${plan.segments.length})`,
      `Route: ${route?.code ?? ''} ${route?.name ?? ''}`,
      `Bus: ${vehicle}${reg} (${bus?.status ?? 'waiting'}) · Progress: ${isUnavailable ? 'unavailable' : `${progress}%`}`,
      `Boarding: ${segment.from} → Alighting: ${segment.to}`,
      `ETA: ${etaText} · ${nextStopText}`,
      `Position (${sourceLabel}): ${coords}`,
    ].join('\n');
  }, [plan, segment, bus, upcoming, activeSegmentIndex, route, progress, sourceLabel, freshnessLabel, isUnavailable]);

  async function shareJourney() {
    if (!shareSummaryText) return;
    setShareOpen(true);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'APSRTC Smart Track Journey Update', text: shareSummaryText });
        setNotice('Journey summary shared.');
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareSummaryText);
        setNotice('Shareable journey summary copied to clipboard.');
      }
    } catch {
      // Keep share panel open for manual copy
    }
  }

  async function saveTrustedContact(event) {
    event.preventDefault();
    localStorage.setItem('apsrtc.passenger.trustedContact', JSON.stringify(trustedContact));
    if (readActiveToken('passenger')) {
      try {
        await updatePassengerMe({ trustedContact });
        setTrustedStatus(`Saved trusted contact ${trustedContact.name || 'details'} to your passenger account.`);
        return;
      } catch {
        // Fall through to local save notice if API call fails
      }
    }
    setTrustedStatus(`Saved trusted contact ${trustedContact.name || 'details'} in this browser.`);
  }

  async function notifyTrustedContact() {
    if (!trustedContact.contact.trim()) {
      setTrustedStatus('Enter a trusted phone number or email first.');
      return;
    }
    localStorage.setItem('apsrtc.passenger.trustedContact', JSON.stringify(trustedContact));
    if (readActiveToken('passenger')) {
      void updatePassengerMe({ trustedContact }).catch(() => {});
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareSummaryText).catch(() => {});
    }
    setTrustedStatus(
      `Prepared live journey alert for ${trustedContact.name || trustedContact.contact} and copied summary to clipboard. Use SMS/Email link below to send.`,
    );
  }

  async function ensurePassengerAuth() {
    if (readActiveToken('passenger')) return readActiveToken('passenger');
    if (!demoAuthEnabled) {
      throw new Error('Sign in or create a free passenger account on the Profile page to send persistent SOS or assistance requests.');
    }
    const session = await createDemoSession('passenger');
    setHasPassengerAuth(true);
    return session.token;
  }

  async function sendQuickSos(event) {
    event.preventDefault();
    setSosBusy(true);
    setError('');
    try {
      const token = await ensurePassengerAuth();
      const payload = {
        busId: bus?._id || '',
        routeCode: route?.code || '',
        tripId: bus?.tripId || '',
        location: !isUnavailable && bus?.location ? { lat: bus.location.lat, lng: bus.location.lng } : undefined,
        message: sosMessage.trim() || `Emergency assistance requested on ${bus?.busNumber ?? route?.code ?? 'tracked journey'}.`,
        severity: 'critical',
      };
      const res = await createSosAlert(payload, token);
      const ref = res?.data?.reference ?? res?.reference ?? 'SOS-LOGGED';
      setNotice(`Emergency SOS recorded (${ref}). Demo alert dispatched to Operations & Crew. For real emergencies call 112 / APSRTC 149.`);
      setSosMessage('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSosBusy(false);
    }
  }

  async function sendQuickAssistance(event) {
    event.preventDefault();
    if (!assistDesc.trim()) return;
    setAssistBusy(true);
    setError('');
    try {
      const token = await ensurePassengerAuth();
      const res = await createAssistanceRequest(
        {
          category: assistCategory,
          description: assistDesc.trim(),
          busId: bus?._id || '',
          stopCode: upcoming[0]?.stopCode || '',
        },
        token,
      );
      const ref = res?.data?.reference ?? 'ASSIST-LOGGED';
      setNotice(`Assistance request submitted (${ref}). View status in Journey Assistance.`);
      setAssistDesc('');
    } catch (err) {
      setError(err.message);
    } finally {
      setAssistBusy(false);
    }
  }

  if (!plan || !route) {
    return (
      <div className="passenger-module">
        <div className="page-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" />PASSENGER JOURNEY</div>
            <h1>Follow my journey</h1>
            <p>Save a route from the journey planner or live tracking to follow your trip in real time.</p>
          </div>
        </div>
        <section className="passenger-empty panel">
          <span><BusFront size={24} /></span>
          <h2>No journey selected</h2>
          <p>Search routes and choose “Follow sample journey”, or pick an active bus from Live Tracking.</p>
          <div className="selection-card-actions">
            <Link className="button button-primary" to="/passenger/routes">Open journey planner <ArrowRight size={14} /></Link>
            <Link className="button button-secondary" to="/passenger/tracking">Open live tracking</Link>
          </div>
        </section>
      </div>
    );
  }

  const gpsBannerLabel = isUnavailable
    ? 'TRACKING UNAVAILABLE · NO LIVE GPS SIGNAL'
    : trackingStatus === 'stale'
      ? `${sourceLabel.toUpperCase()} · STALE SIGNAL (${bus?.gpsAgeSeconds ?? '?'}s ago)`
      : trackingStatus === 'simulated'
        ? 'SIMULATED GPS · DEMO TRACKER (NOT OFFICIAL APSRTC FEED)'
        : `${sourceLabel.toUpperCase()} · ${freshnessLabel}`;

  const boardingStopObj = segmentStops.find((s) => String(s.name).toLowerCase() === String(segment.from).toLowerCase());
  const directionsHref = boardingStopObj?.location
    ? `https://www.google.com/maps/dir/?api=1&destination=${boardingStopObj.location.lat},${boardingStopObj.location.lng}`
    : '';

  const contactValue = trustedContact.contact.trim();
  const isEmail = contactValue.includes('@');
  const contactHref = contactValue
    ? isEmail
      ? `mailto:${encodeURIComponent(contactValue)}?subject=${encodeURIComponent('My APSRTC Smart Track Journey Update')}&body=${encodeURIComponent(shareSummaryText)}`
      : `sms:${encodeURIComponent(contactValue)}?body=${encodeURIComponent(shareSummaryText)}`
    : '';

  const mapFleet = fleet.filter((item) => item.trackingStatus !== 'unavailable');

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />FOLLOW MY JOURNEY</div>
          <h1>{plan.origin} <ArrowRight size={20} /> {plan.destination}</h1>
          <p>
            Active itinerary · leg {activeSegmentIndex + 1} of {plan.segments.length}
            {plan.transferCount > 0 ? ` · ${plan.transferCount} transfer` : ' · direct route'}
          </p>
        </div>
        <div className="follow-actions">
          <button type="button" className="button button-secondary" onClick={shareJourney}>
            <Share2 size={14} /> Share summary
          </button>
          <button type="button" className="button button-secondary" onClick={enableNotifications}>
            <Bell size={14} />{permission === 'granted' ? 'Alerts on' : 'Browser alerts'}
          </button>
          <button type="button" className="button button-secondary" onClick={clearPlan}>
            <Trash2 size={14} /> Clear
          </button>
        </div>
      </div>

      {notice && <div className="inline-alert success"><CheckCircle2 size={15} /><span>{notice}</span></div>}
      {error && <div className="inline-alert error"><span>{error}</span></div>}

      <div className="follow-status-banner">
        <span className={`connection-pill ${connection}`}><i />Socket {connection}</span>
        <span className={`status-pill ${freshnessPillClass(trackingStatus)}`}><i />{freshnessLabel}</span>
        <span><Radio size={14} /> {gpsBannerLabel}</span>
        <span>{lastUpdate ? `Synced ${lastUpdate.toLocaleTimeString()}` : 'Waiting for update'}</span>
      </div>

      {(isUnavailable || trackingStatus === 'stale' || trackingStatus === 'simulated') && (
        <div className={`inline-alert ${isUnavailable ? 'error' : 'warning'}`}>
          <AlertTriangle size={15} />
          <span>
            {isUnavailable
              ? 'Live GPS tracking is unavailable or expired for this bus. Coordinates and stop ETAs are withheld.'
              : trackingStatus === 'stale'
                ? `GPS signal is stale (${bus?.gpsAgeSeconds ?? '?'}s old). Wait for a fresh update before boarding.`
                : 'SIMULATED GPS ACTIVE — This vehicle is currently running on simulated demo telemetry, not an official APSRTC OBU feed.'}
          </span>
        </div>
      )}

      {plan.segments.length > 1 && (
        <div className="leg-tabs panel" role="tablist" aria-label="Journey legs">
          <div className="leg-tabs-head">
            <strong><Repeat2 size={14} /> Multi-leg journey switcher</strong>
            {plan.transferStop && <span>Transfer hub: {plan.transferStop} (~{plan.transferWaitMins ?? 15} min buffer)</span>}
          </div>
          <div className="leg-tabs-row">
            {plan.segments.map((seg, idx) => (
              <button
                key={`${seg.route?.code ?? idx}-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === activeSegmentIndex}
                className={`leg-tab-button ${idx === activeSegmentIndex ? 'active' : ''}`}
                onClick={() => switchLeg(idx)}
              >
                <span>Leg {idx + 1}</span>
                <strong>{seg.from} → {seg.to}</strong>
                <small>{seg.route?.code} · {seg.activeBus?.busNumber ?? 'Check live fleet'}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {shareOpen && (
        <section className="share-box panel">
          <div className="passenger-subhead">
            <strong>Shareable journey summary</strong>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                navigator.clipboard?.writeText(shareSummaryText);
                setNotice('Copied journey summary to clipboard.');
              }}
            >
              <Copy size={13} /> Copy text
            </button>
          </div>
          <pre className="share-preview">{shareSummaryText}</pre>
        </section>
      )}

      <div className="follow-grid">
        <section className="panel follow-map-card">
          <MapShell
            stops={segmentStops}
            buses={mapFleet}
            polylines={polylines}
            focusLocation={isUnavailable ? null : bus?.location}
            onDirectionsRequest={(stop) => {
              if (stop?.location?.lat && stop?.location?.lng) {
                window.open(
                  `https://www.google.com/maps/dir/?api=1&destination=${stop.location.lat},${stop.location.lng}`,
                  '_blank',
                  'noopener,noreferrer',
                );
              }
            }}
            height="470px"
            tag={gpsBannerLabel}
            showLegend
          />
          <div className="follow-map-caption">
            {bus?.busNumber ?? plan.busNumber ?? 'Vehicle pending'}
            {bus?.registrationNumber ? ` (${bus.registrationNumber})` : ''} · {route.name} · {sourceLabel} ({freshnessLabel})
          </div>
        </section>

        <section className="panel follow-details">
          <div className="follow-bus-heading">
            <span><BusFront size={17} /></span>
            <div>
              <small>TRACKED VEHICLE · {bus?.registrationNumber ?? 'REG PENDING'}{bus?.serviceNumber ? ` · SVC ${bus.serviceNumber}` : ''}</small>
              <h2>{bus?.busNumber ?? plan.busNumber ?? 'Awaiting assignment'}</h2>
              <span>{route.code} · {route.name}</span>
            </div>
            <span className={`status-pill ${bus?.status === 'delayed' ? 'delayed' : 'on-time'}`}>
              <i />{bus?.status ?? 'waiting'}
            </span>
          </div>

          <div className="journey-board-alight">
            <div><span>Boarding point</span><strong>{segment.from}</strong></div>
            <ArrowRight size={15} />
            <div><span>Alighting point</span><strong>{segment.to}</strong></div>
          </div>

          <div className="journey-progress-line">
            <div><span>Leg progress</span><strong>{isUnavailable ? 'Unavailable' : `${progress}%`}</strong></div>
            <div className="journey-progress-track"><i style={{ width: `${isUnavailable ? 0 : progress}%` }} /></div>
            <div>
              <span>Current speed &amp; GPS</span>
              <strong>
                {isUnavailable ? 'Unavailable' : `${bus?.speedKph ?? 0} km/h`} · {sourceLabel}
                {bus?.gpsAccuracyMeters != null ? ` (±${Math.round(bus.gpsAccuracyMeters)}m)` : ''}
              </strong>
            </div>
          </div>

          <div className="follow-kpis">
            <div>
              <span>Estimated arrival</span>
              <strong>{!isUnavailable && bus?.etaMinutes != null ? `~${bus.etaMinutes} min` : 'Unavailable'}</strong>
              <small>{isUnavailable ? 'no live GPS signal' : `${sourceLabel.toLowerCase()} estimate`}</small>
            </div>
            <div>
              <span>Distance remaining</span>
              <strong>{!isUnavailable && bus?.remainingKm != null ? `${bus.remainingKm} km` : 'Unavailable'}</strong>
              <small>{bus?.lastGpsAt ? `fix ${bus.gpsAgeSeconds ?? 0}s ago` : 'corridor calculation'}</small>
            </div>
          </div>

          {bus?.status === 'delayed' && (
            <div className="inline-alert warning">
              <AlertTriangle size={15} />
              <span>{bus.delayReason || 'This service is marked delayed. Verify with APSRTC helpline 149.'}</span>
            </div>
          )}

          <div className="selection-card-actions" style={{ marginBottom: '12px' }}>
            {directionsHref && (
              <a className="button button-secondary" href={directionsHref} target="_blank" rel="noreferrer">
                <Navigation size={14} /> Navigate to {segment.from}
              </a>
            )}
            <Link
              className="button button-secondary"
              to={`/passenger/assistant?busId=${encodeURIComponent(activeBusId || '')}&route=${encodeURIComponent(route.code)}&from=${encodeURIComponent(segment.from)}&to=${encodeURIComponent(segment.to)}`}
            >
              <Bot size={14} /> Ask AI about leg
            </Link>
          </div>

          <div className="follow-stop-list">
            <div className="passenger-subhead">
              <strong>Upcoming stops</strong>
              <span>{isUnavailable ? 'withheld' : `${upcoming.length} in feed`}</span>
            </div>
            {!isUnavailable && upcoming.slice(0, 6).map((stop, index) => (
              <div className="follow-stop" key={`${stop.stopCode}-${index}`}>
                <span className={`follow-stop-dot ${index === 0 ? 'next' : ''}`}><MapPin size={12} /></span>
                <div>
                  <strong>{stop.stopName}</strong>
                  <small>{stop.distanceKm} km · {sourceLabel}</small>
                </div>
                <span className="stop-eta">{stop.etaMinutes != null ? `~${stop.etaMinutes} min` : 'Stopped'}</span>
              </div>
            ))}
            {(isUnavailable || !upcoming.length) && (
              <p className="follow-no-stops">
                {isUnavailable
                  ? 'Upcoming stop ETAs are hidden while GPS signal is unavailable.'
                  : 'No upcoming stop estimates are available for this leg yet.'}
              </p>
            )}
          </div>

          {history.length > 0 && (
            <div className="tracking-stops" style={{ marginTop: '12px' }}>
              <div className="passenger-subhead">
                <strong><History size={12} /> Recent GPS breadcrumbs</strong>
                <span>{history.length} fixes</span>
              </div>
              {history.slice(0, 3).map((fix, idx) => (
                <div className="follow-stop" key={fix._id ?? `${fix.recordedAt}-${idx}`}>
                  <span className="follow-stop-dot"><Radio size={11} /></span>
                  <div>
                    <strong>{fix.lat.toFixed(4)}, {fix.lng.toFixed(4)}</strong>
                    <small>{new Date(fix.recordedAt).toLocaleTimeString()} · {fix.speedKph ?? 0} km/h</small>
                  </div>
                  <span className="stop-eta">{describeFreshness(fix.trackingStatus)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="follow-safety-grid">
        <section className="panel trusted-contact-card">
          <div className="passenger-subhead">
            <strong><UserCheck size={15} /> Notify a trusted contact</strong>
            <span>{hasPassengerAuth ? 'Saved to your account & browser' : 'Saved in browser (sign in to sync)'}</span>
          </div>
          <p className="muted-copy">Save a family member or friend’s phone/email to send your live bus number and ETA in one tap.</p>
          <form className="trusted-form" onSubmit={saveTrustedContact}>
            <label className="form-field">
              Contact name
              <input
                value={trustedContact.name}
                onChange={(event) => setTrustedContact((c) => ({ ...c, name: event.target.value }))}
                placeholder="e.g. Lakshmi / Home"
              />
            </label>
            <label className="form-field">
              Phone or email
              <input
                value={trustedContact.contact}
                onChange={(event) => setTrustedContact((c) => ({ ...c, contact: event.target.value }))}
                placeholder="+91 98xxxxxx or name@example.com"
              />
            </label>
            <div className="trusted-actions">
              <button type="submit" className="button button-secondary">Save contact</button>
              <button type="button" className="button button-primary" onClick={notifyTrustedContact}>
                <Send size={14} /> Prepare alert
              </button>
              {contactHref && (
                <a className="button button-secondary" href={contactHref}>
                  <Phone size={14} /> Open {isEmail ? 'Email' : 'SMS'}
                </a>
              )}
            </div>
          </form>
          {trustedStatus && <div className="inline-alert success"><span>{trustedStatus}</span></div>}
        </section>

        <section className="panel sos-card">
          <div className="passenger-subhead">
            <strong><ShieldAlert size={15} /> On-trip Assistance &amp; Emergency SOS</strong>
            <span>{hasPassengerAuth ? 'Signed in' : demoAuthEnabled ? 'Auto demo auth on send' : 'Requires passenger sign-in'}</span>
          </div>
          <p className="muted-copy">
            Send a demo assistance request to bus crew or an SOS alert to Operations Control. Real emergencies: dial <strong>112</strong> or APSRTC Helpline <strong>149</strong>.
          </p>
          <form className="sos-quick-form" onSubmit={sendQuickSos}>
            <label className="form-field">
              Emergency / SOS note (optional)
              <input
                value={sosMessage}
                onChange={(event) => setSosMessage(event.target.value)}
                placeholder="Describe urgent medical, safety, or breakdown issue"
                maxLength={500}
              />
            </label>
            <button type="submit" className="button button-danger" disabled={sosBusy}>
              <ShieldAlert size={14} /> {sosBusy ? 'Sending SOS…' : 'Trigger Demo SOS Alert'}
            </button>
          </form>

          <form className="assist-quick-form" onSubmit={sendQuickAssistance}>
            <div className="assist-inline-fields">
              <select aria-label="Assistance category" value={assistCategory} onChange={(event) => setAssistCategory(event.target.value)}>
                <option value="boarding_help">Boarding help</option>
                <option value="wheelchair">Wheelchair support</option>
                <option value="elderly">Elderly assistance</option>
                <option value="luggage">Luggage help</option>
                <option value="medical">Medical support</option>
              </select>
              <input
                value={assistDesc}
                onChange={(event) => setAssistDesc(event.target.value)}
                placeholder="Quick crew assistance note…"
                maxLength={500}
                required
              />
              <button type="submit" className="button button-secondary" disabled={assistBusy}>
                <LifeBuoy size={14} /> Request
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="panel follow-alerts">
        <div>
          <CheckCircle2 size={17} />
          <div>
            <strong>Journey alerts</strong>
            <span>Optional browser notifications alert for approaching stops, boarding points, and service delays when live or simulated telemetry is active.</span>
          </div>
        </div>
        <span><Clock3 size={14} /> In-page live feed active</span>
      </section>
    </div>
  );
}

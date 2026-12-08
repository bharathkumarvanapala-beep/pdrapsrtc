import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  BusFront,
  CheckCircle2,
  Clock3,
  History,
  LifeBuoy,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  TicketCheck,
} from 'lucide-react';
import MapShell, { describeFreshness, describeGpsSource } from '../../components/MapShell.jsx';
import {
  apiRequest,
  fetchBusGpsHistory,
  fetchGpsBus,
  fetchGpsFleet,
  fetchSimulationStatus,
  readActiveToken,
  updatePassengerMe,
} from '../../lib/api.js';
import { getDemoSocket, subscribeBus, subscribeRoute } from '../../lib/socket.js';
import { routeProgressPercent } from './passengerUtils.js';

function freshnessPillClass(status) {
  if (status === 'live') return 'resolved';
  if (status === 'aging') return 'delayed';
  if (status === 'stale' || status === 'unavailable') return 'open';
  return 'monitoring';
}

function sourceBannerInfo(bus) {
  if (!bus) return null;
  const status = bus.trackingStatus ?? (bus.gpsSource === 'simulated' ? 'simulated' : 'unavailable');
  const sourceLabel = describeGpsSource(bus.gpsSource);
  const ageText = bus.gpsAgeSeconds != null ? `${bus.gpsAgeSeconds}s ago` : 'unknown age';
  const accText = bus.gpsAccuracyMeters != null ? ` · ±${Math.round(bus.gpsAccuracyMeters)} m` : '';

  if (status === 'unavailable') {
    return {
      tone: 'error',
      title: 'TRACKING UNAVAILABLE',
      detail: 'No fresh live GPS fix is available for this bus. Coordinates and live ETAs are withheld rather than displaying expired telemetry.',
    };
  }
  if (status === 'stale') {
    return {
      tone: 'warning',
      title: `${sourceLabel.toUpperCase()} · STALE SIGNAL (${ageText})`,
      detail: `Last ping was received ${ageText}${accText}. Treat this position as outdated until the next telemetry update arrives.`,
    };
  }
  if (status === 'aging') {
    return {
      tone: 'warning',
      title: `${sourceLabel.toUpperCase()} · AGING (${ageText})`,
      detail: `Receiving ${sourceLabel.toLowerCase()} telemetry (${ageText}${accText}).`,
    };
  }
  if (status === 'live') {
    return {
      tone: 'success',
      title: `${sourceLabel.toUpperCase()} · LIVE (${ageText})`,
      detail: `Verified live telemetry active via ${bus.gpsProvider || sourceLabel}${accText}.`,
    };
  }
  return {
    tone: 'warning',
    title: 'SIMULATED GPS · NOT OFFICIAL APSRTC FEED',
    detail: 'Vehicle positions and ETAs for this bus are server-generated demonstration estimates along the route geometry.',
  };
}

export default function PassengerTracking() {
  const [params, setParams] = useSearchParams();
  const requestedBusId = params.get('busId') || params.get('bus') || '';
  const requestedRoute = params.get('route') || params.get('routeCode') || '';

  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [selectedId, setSelectedId] = useState(requestedBusId);
  const [routeFilter, setRouteFilter] = useState(requestedRoute);
  const [upcoming, setUpcoming] = useState([]);
  const [history, setHistory] = useState([]);
  const [fleetSummary, setFleetSummary] = useState(null);
  const [simStatus, setSimStatus] = useState(null);
  const [connection, setConnection] = useState('connecting');
  const [error, setError] = useState('');
  const [lastUpdate, setLastUpdate] = useState(null);

  useEffect(() => {
    if (requestedBusId && requestedBusId !== selectedId) {
      setSelectedId(requestedBusId);
    }
    if (requestedRoute !== routeFilter) {
      setRouteFilter(requestedRoute);
    }
  }, [requestedBusId, requestedRoute]);

  const filteredFleet = useMemo(() => {
    const active = buses.filter((bus) => ['active', 'delayed'].includes(bus.status) || bus.trackingStatus === 'live');
    if (!routeFilter) return active;
    const byRoute = active.filter((bus) => bus.routeId === routeFilter);
    return byRoute.length ? byRoute : active;
  }, [buses, routeFilter]);

  const selectedBus = useMemo(() => {
    if (selectedId) {
      const exact = buses.find((bus) => String(bus._id) === String(selectedId));
      if (exact) return exact;
    }
    if (routeFilter) {
      const routeMatch = buses.find((bus) => bus.routeId === routeFilter && ['active', 'delayed'].includes(bus.status));
      if (routeMatch) return routeMatch;
    }
    return buses.find((bus) => ['active', 'delayed'].includes(bus.status)) ?? buses[0] ?? null;
  }, [buses, selectedId, routeFilter]);

  const route = routes.find((item) => item.code === selectedBus?.routeId);
  const progress = routeProgressPercent(selectedBus, route);

  const load = useCallback(async () => {
    try {
      const [fleet, routePayload, simPayload] = await Promise.all([
        fetchGpsFleet(),
        apiRequest('/routes'),
        fetchSimulationStatus().catch(() => null),
      ]);
      setBuses(fleet.data ?? []);
      setFleetSummary(fleet.summary ?? null);
      setRoutes(routePayload.data ?? []);
      if (simPayload?.data) setSimStatus(simPayload.data);
      setLastUpdate(new Date());
      setError('');
    } catch (requestError) {
      setError(`${requestError.message}. Start the local backend to view live or simulated fleet data.`);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 12_000);
    return () => clearInterval(timer);
  }, [load]);

  const loadSelectedBusDetails = useCallback(async (busId) => {
    if (!busId) {
      setUpcoming([]);
      setHistory([]);
      return;
    }
    try {
      const [detailPayload, historyPayload] = await Promise.all([
        fetchGpsBus(busId).catch(() => null),
        fetchBusGpsHistory(busId, { limit: 25 }).catch(() => null),
      ]);
      if (detailPayload?.data) {
        setUpcoming(detailPayload.data.upcomingStops ?? []);
        setBuses((current) =>
          current.map((item) => (String(item._id) === String(busId) ? { ...item, ...detailPayload.data, _id: item._id } : item)),
        );
      } else {
        setUpcoming([]);
      }
      setHistory(historyPayload?.data ?? detailPayload?.data?.recentHistory ?? []);
    } catch {
      setUpcoming([]);
    }
  }, []);

  useEffect(() => {
    void loadSelectedBusDetails(selectedBus?._id);
  }, [selectedBus?._id, selectedBus?.location?.updatedAt, selectedBus?.lastGpsAt, loadSelectedBusDetails]);

  useEffect(() => {
    const socket = getDemoSocket('passenger');
    const onConnect = () => setConnection('connected');
    const onDisconnect = () => setConnection('disconnected');

    const applyUpdates = (incomingList, generatedAt) => {
      const updates = new Map(incomingList.map((bus) => [String(bus.busId ?? bus._id), bus]));
      setBuses((current) =>
        current.map((bus) => {
          const patch = updates.get(String(bus._id));
          if (!patch) return bus;
          return {
            ...bus,
            ...patch,
            _id: bus._id,
            gpsSource: patch.gpsSource ?? patch.location?.source ?? bus.gpsSource,
            trackingStatus: patch.trackingStatus ?? bus.trackingStatus,
          };
        }),
      );
      setLastUpdate(new Date(generatedAt ?? Date.now()));
    };

    const onFleetPositions = (message) => applyUpdates(message?.positions ?? [], message?.generatedAt);
    const onBusLocation = (message) => {
      if (message?.busId || message?._id) applyUpdates([message], message.generatedAt);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('fleet:positions', onFleetPositions);
    socket.on('bus:location', onBusLocation);
    socket.connect();
    if (socket.connected) setConnection('connected');

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('fleet:positions', onFleetPositions);
      socket.off('bus:location', onBusLocation);
    };
  }, []);

  useEffect(() => {
    if (!selectedBus?._id) return undefined;
    return subscribeBus(selectedBus._id, 'passenger');
  }, [selectedBus?._id]);

  useEffect(() => {
    if (!route?.code) return undefined;
    return subscribeRoute(route.code, 'passenger');
  }, [route?.code]);

  function selectBus(busId) {
    setSelectedId(busId);
    const nextParams = {};
    if (busId) nextParams.busId = busId;
    if (routeFilter) nextParams.route = routeFilter;
    setParams(nextParams, { replace: true });
  }

  function changeRouteFilter(nextRoute) {
    setRouteFilter(nextRoute);
    const nextParams = {};
    if (nextRoute) nextParams.route = nextRoute;
    const match = buses.find((b) => (!nextRoute || b.routeId === nextRoute) && ['active', 'delayed'].includes(b.status));
    if (match) {
      setSelectedId(match._id);
      nextParams.busId = match._id;
    }
    setParams(nextParams, { replace: true });
  }

  function followBus() {
    if (!selectedBus || !route) return;
    const segment = {
      route,
      from: route.origin,
      to: route.destination,
      stops: route.stops,
      estimatedDurationMins: route.estimatedDurationMins,
      activeBus: {
        busId: selectedBus._id,
        busNumber: selectedBus.busNumber,
        registrationNumber: selectedBus.registrationNumber,
        serviceNumber: selectedBus.serviceNumber,
        status: selectedBus.status,
        gpsSource: selectedBus.gpsSource ?? 'simulated',
        trackingStatus: selectedBus.trackingStatus ?? 'simulated',
      },
    };
    const plan = {
      origin: route.origin,
      destination: route.destination,
      segments: [segment],
      durationMins: route.estimatedDurationMins,
      transferCount: 0,
      busId: selectedBus._id,
      busNumber: selectedBus.busNumber,
      activeSegmentIndex: 0,
      selectedAt: new Date().toISOString(),
      label: 'Tracked itinerary',
    };
    localStorage.setItem('apsrtc.passenger.follow', JSON.stringify(plan));
    if (readActiveToken('passenger')) {
      void updatePassengerMe({ activeFollowPlan: plan }).catch(() => {});
    }
  }

  const trackingStatus = selectedBus?.trackingStatus ?? (selectedBus?.gpsSource === 'simulated' ? 'simulated' : 'unavailable');
  const isUnavailable = trackingStatus === 'unavailable';
  const sourceLabel = describeGpsSource(selectedBus?.gpsSource ?? 'simulated');
  const freshnessLabel = describeFreshness(trackingStatus);
  const banner = sourceBannerInfo(selectedBus);

  const historyPolylines = useMemo(() => {
    if (!history.length || isUnavailable) return [];
    const chronological = [...history].reverse();
    const positions = chronological
      .map((point) => [point.lat, point.lng])
      .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
    if (positions.length < 2) return [];
    return [{
      id: `gps-trail-${selectedBus?._id ?? 'bus'}`,
      positions,
      color: '#2563eb',
      weight: 4,
      opacity: 0.85,
      dashArray: '4 5',
      label: `${selectedBus?.busNumber ?? 'Bus'} recent GPS trail (${positions.length} fixes)`,
    }];
  }, [history, isUnavailable, selectedBus?._id, selectedBus?.busNumber]);

  const mapBuses = useMemo(
    () => buses.filter((item) => item.trackingStatus !== 'unavailable'),
    [buses],
  );

  const nextStop = upcoming[0] ?? selectedBus?.nextStop ?? null;
  const assistantLink = selectedBus && route
    ? `/passenger/assistant?busId=${encodeURIComponent(selectedBus._id)}&route=${encodeURIComponent(route.code)}&from=${encodeURIComponent(route.origin)}&to=${encodeURIComponent(route.destination)}`
    : '/passenger/assistant';

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />REAL-TIME BUS GPS TRACKING</div>
          <h1>Track live &amp; simulated fleet</h1>
          <p>Inspect vehicle telemetry, GPS freshness, official vs simulated source status, and stop ETAs.</p>
        </div>
        <div className="tracking-badges">
          <span className={`connection-pill ${connection}`}><span />Socket {connection}</span>
          <span className={`status-pill ${freshnessPillClass(trackingStatus)}`}>
            <i />{freshnessLabel}
          </span>
          <span className="simulated-source-chip"><Radio size={14} />{sourceLabel.toUpperCase()}</span>
        </div>
      </div>

      {error && <div className="inline-alert error">{error}</div>}

      {banner && (
        <div className={`inline-alert ${banner.tone}`}>
          {banner.tone === 'success' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span><strong>{banner.title}:</strong> {banner.detail}</span>
        </div>
      )}

      <div className="tracking-toolbar panel">
        <label className="form-field">
          <span>Select vehicle ({filteredFleet.length} active{fleetSummary ? ` · ${fleetSummary.live} live / ${fleetSummary.simulated} simulated` : ''})</span>
          <select value={selectedBus?._id ?? ''} onChange={(event) => selectBus(event.target.value)}>
            {filteredFleet.map((bus) => (
              <option key={bus._id} value={bus._id}>
                {bus.busNumber} ({bus.registrationNumber ?? bus._id}) · {bus.routeId} · {describeFreshness(bus.trackingStatus)} · {bus.status}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field" style={{ maxWidth: '220px' }}>
          <span>Filter by route</span>
          <select value={routeFilter} onChange={(event) => changeRouteFilter(event.target.value)}>
            <option value="">All routes</option>
            {routes.map((item) => (
              <option key={item.code} value={item.code}>{item.code} · {item.origin} → {item.destination}</option>
            ))}
          </select>
        </label>
        <div className="tracking-toolbar-meta">
          <span className={`status-pill ${simStatus?.enabled ? 'on-time' : 'monitoring'}`}>
            <i />Simulator: {simStatus ? (simStatus.enabled ? 'Running' : 'Paused') : 'Checking'}
          </span>
          <button type="button" className="button button-secondary" onClick={() => void load()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div className="tracking-layout">
        <section className="panel passenger-tracking-map-panel">
          <MapShell
            buses={mapBuses}
            selectedRoute={route}
            polylines={historyPolylines}
            focusLocation={isUnavailable ? null : selectedBus?.location}
            onSelectBus={(bus) => selectBus(bus._id)}
            height="540px"
            tag={banner?.title ?? sourceLabel.toUpperCase()}
            showLegend
          />
          <div className="tracking-map-footer">
            <span><i className="active-dot" />Live / Active</span>
            <span><i className="delay-dot" />Delayed / Aging</span>
            <span><Radio size={13} />{sourceLabel} ({freshnessLabel})</span>
            <span>{lastUpdate ? `Synced ${lastUpdate.toLocaleTimeString()}` : <><RefreshCw size={12} />Waiting for positions</>}</span>
          </div>
        </section>

        <aside className="panel tracking-detail-panel">
          <div className="passenger-subhead">
            <strong>Selected vehicle</strong>
            <span>{fleetSummary ? `${fleetSummary.officialCount + fleetSummary.crewCount} genuine · ${fleetSummary.simulated} simulated` : `${filteredFleet.length} moving`}</span>
          </div>

          {selectedBus && route ? (
            <>
              <div className="tracking-bus-title">
                <span><BusFront size={18} /></span>
                <div>
                  <small>{selectedBus.routeId} · {selectedBus.busType ?? 'APSRTC SERVICE'}</small>
                  <h2>{selectedBus.busNumber}</h2>
                </div>
                <span className={`status-pill ${selectedBus.status === 'delayed' ? 'delayed' : 'on-time'}`}>
                  <i />{selectedBus.status}
                </span>
              </div>
              <p className="tracking-route-name">
                {route.name} · Destination: <strong>{route.destination}</strong>
              </p>

              <div className="tracking-progress">
                <div><span>Approximate route progress</span><strong>{isUnavailable ? 'Unavailable' : `${progress}%`}</strong></div>
                <div className="journey-progress-track"><i style={{ width: `${isUnavailable ? 0 : progress}%` }} /></div>
              </div>

              <div className="tracking-info-grid">
                <div>
                  <span>Registration / Service No.</span>
                  <strong>{selectedBus.registrationNumber || '—'}{selectedBus.serviceNumber ? ` · Svc ${selectedBus.serviceNumber}` : ''}</strong>
                </div>
                <div>
                  <span>GPS source &amp; freshness</span>
                  <strong>{sourceLabel} · {freshnessLabel}</strong>
                </div>
                <div>
                  <span>Current location</span>
                  <strong>
                    {isUnavailable || !selectedBus.location
                      ? 'Unavailable (no live fix)'
                      : `${selectedBus.location.lat.toFixed(5)}, ${selectedBus.location.lng.toFixed(5)}`}
                  </strong>
                </div>
                <div>
                  <span>Speed &amp; accuracy</span>
                  <strong>
                    {isUnavailable ? '—' : `${selectedBus.speedKph ?? 0} km/h`}
                    {selectedBus.gpsAccuracyMeters != null ? ` · ±${Math.round(selectedBus.gpsAccuracyMeters)} m` : ''}
                  </strong>
                </div>
                <div>
                  <span>Next stop</span>
                  <strong>{nextStop ? `${nextStop.stopName} (~${nextStop.etaMinutes ?? '—'} min)` : 'Unavailable'}</strong>
                </div>
                <div>
                  <span>Destination ETA</span>
                  <strong>{isUnavailable || selectedBus.etaMinutes == null ? 'Unavailable' : `~${selectedBus.etaMinutes} min`}</strong>
                </div>
                <div>
                  <span>Last GPS update</span>
                  <strong>
                    {selectedBus.lastGpsAt || selectedBus.location?.updatedAt
                      ? new Date(selectedBus.lastGpsAt || selectedBus.location.updatedAt).toLocaleTimeString()
                      : 'Not available'}
                    {selectedBus.gpsAgeSeconds != null ? ` (${selectedBus.gpsAgeSeconds}s ago)` : ''}
                  </strong>
                </div>
                <div>
                  <span>Telemetry provider</span>
                  <strong>{selectedBus.gpsProvider || sourceLabel}</strong>
                </div>
              </div>

              {selectedBus.status === 'delayed' && (
                <div className="tracking-delay-note">
                  <ShieldAlert size={15} />
                  <span>
                    {selectedBus.delayReason
                      ? `Delay advisory: ${selectedBus.delayReason}`
                      : 'Delayed service flag active. Check official APSRTC enquiry (149) for live disruption updates.'}
                  </span>
                </div>
              )}

              <div className="tracking-stops">
                <div className="passenger-subhead"><strong>Upcoming stops</strong><span>{isUnavailable ? 'withheld (unavailable)' : 'calculated ETAs'}</span></div>
                {!isUnavailable && upcoming.slice(0, 6).map((stop, index) => (
                  <div className="follow-stop" key={`${stop.stopCode}-${index}`}>
                    <span className={`follow-stop-dot ${index === 0 ? 'next' : ''}`}><MapPin size={12} /></span>
                    <div>
                      <strong>{stop.stopName}</strong>
                      <small>{stop.distanceKm} km away</small>
                    </div>
                    <span className="stop-eta">{stop.etaMinutes != null ? `~${stop.etaMinutes} min` : 'Stopped'}</span>
                  </div>
                ))}
                {(isUnavailable || !upcoming.length) && (
                  <p className="follow-no-stops">
                    {isUnavailable
                      ? 'Stop ETAs are hidden while GPS tracking is unavailable.'
                      : 'No next-stop ETA is available from the current feed.'}
                  </p>
                )}
              </div>

              <div className="tracking-stops">
                <div className="passenger-subhead">
                  <strong><History size={12} /> GPS history trail</strong>
                  <span>{history.length} persisted fixes</span>
                </div>
                {history.slice(0, 4).map((fix, idx) => (
                  <div className="follow-stop" key={fix._id ?? `${fix.recordedAt}-${idx}`}>
                    <span className="follow-stop-dot"><Radio size={11} /></span>
                    <div>
                      <strong>{fix.lat.toFixed(4)}, {fix.lng.toFixed(4)} · {fix.speedKph ?? 0} km/h</strong>
                      <small>
                        {new Date(fix.recordedAt).toLocaleTimeString()} · {describeGpsSource(fix.gpsSource)}
                        {fix.accuracyMeters != null ? ` · ±${Math.round(fix.accuracyMeters)}m` : ''}
                      </small>
                    </div>
                    <span className="stop-eta">{describeFreshness(fix.trackingStatus)}</span>
                  </div>
                ))}
                {!history.length && (
                  <p className="follow-no-stops">
                    No persisted live GPS history yet for this bus (history records crew &amp; authorized telemetry fixes).
                  </p>
                )}
              </div>

              <div className="tracking-action-stack">
                <Link className="button button-primary tracking-follow-button" to="/passenger/follow-journey" onClick={followBus}>
                  Follow this journey <ArrowRight size={14} />
                </Link>
                <div className="tracking-secondary-links">
                  <Link className="button button-secondary" to={assistantLink}>
                    <Bot size={14} /> Ask AI about bus
                  </Link>
                  <Link className="button button-secondary" to="/passenger/reservations">
                    <TicketCheck size={14} /> Book seat
                  </Link>
                </div>
                <Link className="button button-secondary" to={`/passenger/assistance?busId=${encodeURIComponent(selectedBus._id)}&route=${encodeURIComponent(route.code)}`}>
                  <LifeBuoy size={14} /> Assistance / SOS
                </Link>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <BusFront size={20} />
              <strong>Select an active vehicle</strong>
              <span>Choose a bus from the fleet list or map to view telemetry.</span>
            </div>
          )}
        </aside>
      </div>

      <div className="module-note">
        <Clock3 size={15} />
        <span>
          Positions update via Socket.IO room subscriptions (`fleet`, `bus:&lt;id&gt;`, `route:&lt;code&gt;`).
          Live/official GPS fixes are clearly distinguished from simulated demo positions and stale/unavailable signals.
        </span>
      </div>
    </div>
  );
}

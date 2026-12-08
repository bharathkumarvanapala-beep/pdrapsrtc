import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  Bot,
  BusFront,
  Compass,
  ExternalLink,
  LifeBuoy,
  LocateFixed,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Radio,
  Search,
  ShieldQuestion,
  Sparkles,
  TicketCheck,
  TrainFront,
} from 'lucide-react';
import MapShell, { describeFreshness, describeGpsSource } from '../../components/MapShell.jsx';
import PlaceAutocomplete from '../../components/PlaceAutocomplete.jsx';
import {
  apiRequest,
  computeRoadRoute,
  fetchGpsFleet,
  fetchMapsConfig,
  fetchPaderuNetwork,
  fetchSimulationStatus,
  fetchStops,
} from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import { nearestStops } from './passengerUtils.js';

const quickActions = [
  { label: 'Find buses', detail: 'Road distance, transfers & Paderu', to: '/passenger/routes', icon: BusFront },
  { label: 'Nearby stops', detail: 'Stops, distances & live ETAs', to: '/passenger/stops', icon: MapPin },
  { label: 'Book demo seat', detail: 'Seat selection & PNR preview', to: '/passenger/reservations', icon: TicketCheck },
  { label: 'Live GPS map', detail: 'Live, aging, stale & simulated', to: '/passenger/tracking', icon: Activity },
  { label: 'Paderu network', detail: 'Ghat corridors & depot info', to: '/passenger/station-guide?focus=paderu', icon: TrainFront },
  { label: 'AI Travel Assistant', detail: 'EN / తెలుగు / हिन्दी help', to: '/passenger/assistant', icon: Bot },
  { label: 'Follow my journey', detail: 'Track a selected bus live', to: '/passenger/follow-journey', icon: Compass },
  { label: 'Journey assistance', detail: 'SOS, lost & found, accessibility', to: '/passenger/assistance', icon: LifeBuoy },
  { label: 'Complaints', detail: 'File & track service feedback', to: '/passenger/complaints', icon: MessageSquare },
];

const AI_QUICK_PROMPTS = [
  'Where is my Paderu to Visakhapatnam bus?',
  'My bus has not arrived at the stop',
  'Paderu Depot phone & ghat routes',
  'నా బస్సు ఎక్కడ ఉంది? (Telugu)',
  'पाडेरू से विशाखापत्तनम बस (Hindi)',
];

function freshnessBadgeClass(status) {
  if (status === 'live') return 'gps-live';
  if (status === 'aging') return 'gps-aging';
  if (status === 'stale') return 'gps-stale';
  if (status === 'unavailable') return 'gps-unavailable';
  return 'gps-simulated';
}

export default function PassengerHome() {
  const navigate = useNavigate();
  const [stops, setStops] = useState([]);
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [paderuInfo, setPaderuInfo] = useState(null);
  const [mapsConfig, setMapsConfig] = useState(null);
  const [simStatus, setSimStatus] = useState(null);

  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [originPlace, setOriginPlace] = useState(null);
  const [destinationPlace, setDestinationPlace] = useState(null);
  const [aiQuestion, setAiQuestion] = useState('');

  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [formError, setFormError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loadingHome, setLoadingHome] = useState(true);
  const [selectedStop, setSelectedStop] = useState(null);
  const [selectedBus, setSelectedBus] = useState(null);
  const [stopDirections, setStopDirections] = useState(null);
  const [directionsLoading, setDirectionsLoading] = useState(false);

  const closeStops = useMemo(() => nearestStops(stops, userLocation, 5, 60), [stops, userLocation]);
  const displayStops = userLocation ? closeStops : stops.slice(0, 5);

  const fleetCounts = useMemo(() => {
    const counts = { live: 0, aging: 0, stale: 0, unavailable: 0, simulated: 0 };
    for (const bus of buses) {
      const key = bus.trackingStatus ?? (bus.gpsSource === 'simulated' ? 'simulated' : 'unavailable');
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [buses]);

  const loadHomeData = useCallback(async () => {
    setLoadingHome(true);
    setLoadError('');
    try {
      const [stopPayload, fleetPayload, routePayload] = await Promise.all([
        fetchStops(),
        fetchGpsFleet(),
        apiRequest('/routes'),
      ]);
      setStops(stopPayload.data ?? []);
      setBuses(fleetPayload.data ?? []);
      setRoutes(routePayload.data ?? []);
    } catch (error) {
      setLoadError(`${error.message || 'Backend temporarily unavailable'}. You can still use quick actions or retry.`);
    } finally {
      setLoadingHome(false);
    }

    fetchPaderuNetwork()
      .then((payload) => setPaderuInfo(payload?.data ?? payload ?? null))
      .catch(() => {});
    fetchMapsConfig()
      .then((payload) => setMapsConfig(payload?.data ?? null))
      .catch(() => {});
    fetchSimulationStatus()
      .then((payload) => setSimStatus(payload?.data ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    void loadHomeData();

    const socket = getDemoSocket('passenger');
    const update = (message) => {
      if (!alive) return;
      const updates = new Map((message?.positions ?? []).map((bus) => [String(bus.busId), bus]));
      setBuses((current) =>
        current.map((bus) => (updates.has(String(bus._id)) ? { ...bus, ...updates.get(String(bus._id)), _id: bus._id } : bus)),
      );
    };
    socket.on('fleet:positions', update);
    try {
      socket.connect();
    } catch {
      // Non-fatal if WebSocket is temporarily blocked
    }

    return () => {
      alive = false;
      socket.off('fleet:positions', update);
    };
  }, [loadHomeData]);

  function locateMe() {
    setLocationError('');
    setFormError('');
    if (!navigator.geolocation) {
      setLocationError('Location is not available in this browser. Enter a city, station or stop instead.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location = { lat: position.coords.latitude, lng: position.coords.longitude, capturedAt: new Date().toISOString() };
        setUserLocation(location);
        const closest = nearestStops(stops, location, 1, 80)[0];
        if (closest) {
          setOrigin(closest.name);
          setOriginPlace({ label: closest.name, lat: closest.location?.lat, lng: closest.location?.lng, stop: closest });
        } else {
          setLocationError('No nearby stop record matched within 80 km. Enter a city or stop manually.');
        }
      },
      (error) => {
        setLocationError(
          error.code === 1
            ? 'Location permission was not granted. You can still enter a place manually.'
            : 'Could not read the location. Enter a place manually.',
        );
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 },
    );
  }

  function swapPlaces() {
    setFormError('');
    setOrigin(destination);
    setDestination(origin);
    setOriginPlace(destinationPlace);
    setDestinationPlace(originPlace);
  }

  function search(event) {
    event.preventDefault();
    setFormError('');
    const fromVal = origin.trim();
    const toVal = destination.trim();
    if (!fromVal) {
      setFormError('Please enter a starting city, station, or stop (or tap "Use my location").');
      return;
    }
    if (!toVal) {
      setFormError('Please enter a destination.');
      return;
    }
    if (fromVal.toLocaleLowerCase('en-IN') === toVal.toLocaleLowerCase('en-IN')) {
      setFormError('Origin and destination must be different places.');
      return;
    }

    const query = new URLSearchParams({ from: fromVal, to: toVal });
    if (Number.isFinite(originPlace?.lat) && Number.isFinite(originPlace?.lng)) {
      query.set('fromLat', String(originPlace.lat));
      query.set('fromLng', String(originPlace.lng));
    }
    if (originPlace?.placeId) query.set('fromPlaceId', originPlace.placeId);
    if (Number.isFinite(destinationPlace?.lat) && Number.isFinite(destinationPlace?.lng)) {
      query.set('toLat', String(destinationPlace.lat));
      query.set('toLng', String(destinationPlace.lng));
    }
    if (destinationPlace?.placeId) query.set('toPlaceId', destinationPlace.placeId);

    navigate(`/passenger/routes?${query.toString()}`);
  }

  function submitAiQuestion(event) {
    event.preventDefault();
    const prompt = aiQuestion.trim();
    const query = new URLSearchParams();
    if (prompt) query.set('prompt', prompt);
    if (origin.trim()) query.set('from', origin.trim());
    if (destination.trim()) query.set('to', destination.trim());
    const qs = query.toString();
    navigate(`/passenger/assistant${qs ? `?${qs}` : ''}`);
  }

  async function requestStopDirections(stop) {
    if (!stop?.location || !userLocation) {
      setLocationError('Tap "Use my location" first to calculate road directions to this stop.');
      return;
    }
    setDirectionsLoading(true);
    setStopDirections(null);
    try {
      const res = await computeRoadRoute({
        origin: { lat: userLocation.lat, lng: userLocation.lng, label: 'My location' },
        destination: { lat: stop.location.lat, lng: stop.location.lng, label: stop.name },
        travelMode: 'DRIVE',
      });
      setStopDirections({ stopId: stop._id, ...(res?.data ?? {}) });
    } catch {
      setStopDirections({ stopId: stop._id, distanceSource: 'unavailable-google-maps-error', distanceKm: null });
    } finally {
      setDirectionsLoading(false);
    }
  }

  const nearest = closeStops[0];
  const paderuCorridorsCount = paderuInfo?.corridors?.length ?? routes.filter((r) => r.code?.startsWith('PDR-') || r.depotId === 'depot-pdr').length;
  const paderuEnquiry = paderuInfo?.depot?.enquiryPhones?.[0] ?? '9491016325';
  const assistantContextParams = new URLSearchParams();
  if (origin.trim()) assistantContextParams.set('from', origin.trim());
  if (destination.trim()) assistantContextParams.set('to', destination.trim());
  const assistantLink = `/passenger/assistant${assistantContextParams.toString() ? `?${assistantContextParams.toString()}` : ''}`;

  return (
    <div className="passenger-home">
      <section className="passenger-hero">
        <div className="passenger-hero-copy">
          <div className="eyebrow"><span className="eyebrow-line" />PASSENGER JOURNEY HUB</div>
          <h1>Find your way across Andhra Pradesh &amp; Paderu.</h1>
          <p>
            Search road-routed corridors, inspect live or simulated GPS telemetry, reserve demo seats,
            or ask the multilingual AI Assistant in English, Telugu, or Hindi.
          </p>
          <div className="passenger-trust">
            <span>{mapsConfig?.provider === 'google' ? 'GOOGLE MAPS + ROAD ROUTES' : 'OSM MAP · CORRIDOR POLYLINE'}</span>
            <span>{fleetCounts.live > 0 ? `${fleetCounts.live} LIVE GPS` : 'SIMULATED GPS DEMO'}</span>
            <span>PUBLIC PADERU CORRIDORS</span>
          </div>
        </div>

        <form className="journey-search-card" onSubmit={search} noValidate>
          <div className="journey-search-title">
            <div>
              <strong>Where do you want to go?</strong>
              <span>Search stations, towns, mandals, or places with autocomplete.</span>
            </div>
            <Search size={18} />
          </div>

          <div className="journey-field">
            <span>FROM</span>
            <PlaceAutocomplete
              value={origin}
              onChange={(val) => { setOrigin(val); setOriginPlace(null); setFormError(''); }}
              onSelect={(place) => { setOrigin(place.label); setOriginPlace(place); setFormError(''); }}
              stops={stops}
              userLocation={userLocation}
              placeholder="e.g. Paderu, Visakhapatnam, Vijayawada"
              ariaLabel="Starting place"
              required
            />
          </div>

          <div className="journey-card-controls">
            <button className="location-use-button" type="button" onClick={locateMe}>
              <LocateFixed size={15} />Use my location <small>only when tapped</small>
            </button>
            <button className="swap-button" type="button" onClick={swapPlaces} aria-label="Swap origin and destination">
              <ArrowLeftRight size={14} /> Swap
            </button>
          </div>

          <div className="journey-field">
            <span>TO</span>
            <PlaceAutocomplete
              value={destination}
              onChange={(val) => { setDestination(val); setDestinationPlace(null); setFormError(''); }}
              onSelect={(place) => { setDestination(place.label); setDestinationPlace(place); setFormError(''); }}
              stops={stops}
              userLocation={userLocation}
              placeholder="e.g. Visakhapatnam, Araku, Guntur"
              ariaLabel="Destination place"
              required
            />
          </div>

          {(formError || locationError || loadError) && (
            <div className="passenger-inline-message" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span>{formError || locationError || loadError}</span>
              {loadError && !formError && (
                <button type="button" className="button button-secondary" style={{ height: 28, padding: '0 10px', fontSize: 10 }} onClick={() => void loadHomeData()}>
                  Retry
                </button>
              )}
            </div>
          )}

          <button className="button button-primary passenger-search-submit" type="submit">
            <Search size={16} />Plan journey <ArrowRight size={16} />
          </button>

          <div className="hero-shortcut-links">
            <Link to="/passenger/routes?from=Paderu&to=Visakhapatnam">Paderu → Vizag</Link>
            <Link to="/passenger/routes?from=Paderu&to=Narsipatnam">Paderu → Narsipatnam</Link>
            <Link to="/passenger/routes?from=Vijayawada&to=Guntur">Vijayawada → Guntur</Link>
            <Link to={assistantLink}><Bot size={11} /> Ask AI about route</Link>
          </div>

          <small className="search-card-disclaimer">
            {mapsConfig?.serverRoutesEnabled
              ? 'Road distances use Google Routes API or verified corridor polylines.'
              : 'Road distances use verified corridor polylines when Google Routes key is unset.'}{' '}
            Confirm live schedules through APSRTC official channels.
          </small>
        </form>
      </section>

      <section className="gps-status-strip panel" aria-label="Live fleet GPS status summary">
        <div className="gps-strip-info">
          <Radio size={16} className={fleetCounts.live > 0 || simStatus?.enabled ? 'text-teal' : ''} />
          <div>
            <strong>Fleet Telemetry Status</strong>
            <span>
              {fleetCounts.live > 0
                ? 'Live GPS devices are active alongside demonstration vehicles.'
                : simStatus?.enabled
                  ? 'Demonstration mode active — vehicle positions are server-simulated.'
                  : 'Telemetry monitor ready — inspect live, aging, stale, or simulated vehicle status.'}
            </span>
          </div>
        </div>
        <div className="gps-strip-badges">
          <span className="gps-badge gps-live">LIVE: {fleetCounts.live}</span>
          <span className="gps-badge gps-aging">AGING: {fleetCounts.aging}</span>
          <span className="gps-badge gps-stale">STALE: {fleetCounts.stale}</span>
          <span className="gps-badge gps-simulated">SIMULATED: {fleetCounts.simulated}</span>
          <Link className="button button-secondary" to="/passenger/tracking">
            Track Fleet <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      <section className="ai-quick-bar panel" aria-label="Quick AI Assistant">
        <div className="ai-quick-bar-head">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" />AI TRANSPORT ASSISTANT (EN · తెలుగు · हिन्दी)</div>
            <h2>Ask about buses, Paderu routes, live delays, or travel help</h2>
          </div>
          <Link className="panel-link" to={assistantLink}>Open full chat <ArrowRight size={14} /></Link>
        </div>
        <form className="ai-quick-form" onSubmit={submitAiQuestion}>
          <input
            aria-label="Ask AI Assistant a question"
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            placeholder="e.g. Where is my Paderu to Visakhapatnam bus? / నా బస్సు ఎక్కడ ఉంది? / पाडेरू बस कब है?"
            maxLength={400}
          />
          <button type="submit" className="button button-primary">
            <Sparkles size={14} /> Ask AI
          </button>
        </form>
        <div className="ai-quick-chips">
          {AI_QUICK_PROMPTS.map((prompt) => {
            const p = new URLSearchParams({ prompt });
            if (origin.trim()) p.set('from', origin.trim());
            if (destination.trim()) p.set('to', destination.trim());
            return (
              <Link key={prompt} className="ai-quick-chip" to={`/passenger/assistant?${p.toString()}`}>
                {prompt}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="paderu-spotlight panel">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />ALLURI SITHARAMA RAJU DISTRICT</div>
          <h2>Paderu Depot &amp; Agency Connectivity</h2>
          <p>
            Explore {paderuCorridorsCount || 'verified'} Paderu ghat &amp; regional corridors connecting Visakhapatnam, Narsipatnam,
            Araku, Chintapalli, Chodavaram, Rajamahendravaram &amp; Kakinada.
          </p>
        </div>
        <div className="paderu-spotlight-actions">
          <span className="paderu-phone-chip"><Phone size={13} /> Paderu Enquiry: {paderuEnquiry} · Helpline: 149</span>
          <Link className="button button-secondary" to="/passenger/station-guide?focus=paderu">
            Depot &amp; Station Guide <ArrowRight size={14} />
          </Link>
          <Link className="button button-primary" to="/passenger/assistant?from=Paderu&prompt=Paderu%20Depot%20corridors%20and%20contacts">
            <Bot size={14} /> Ask AI about Paderu
          </Link>
        </div>
      </section>

      <section className="passenger-map-section panel">
        <div className="passenger-section-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" />EXPLORE THE AREA</div>
            <h2>Stops, services and live bus telemetry</h2>
            <p>
              Map provider: {mapsConfig?.provider === 'google' ? 'Google Maps (with OSM fallback)' : 'OpenStreetMap / Leaflet'}.
              Select a stop or bus to inspect road directions, tracking freshness, or ask AI.
            </p>
          </div>
          <Link className="panel-link" to="/passenger/tracking">Open live map <ArrowRight size={14} /></Link>
        </div>

        <MapShell
          stops={stops}
          buses={buses}
          userLocation={userLocation}
          focusLocation={selectedStop?.location ?? selectedBus?.location}
          guideToStop={selectedStop}
          directionsPolyline={stopDirections?.stopId && selectedStop?._id && stopDirections.stopId === selectedStop._id ? stopDirections.path : null}
          onSelectStop={(stop) => { setSelectedBus(null); setSelectedStop(stop); setStopDirections(null); }}
          onSelectBus={(bus) => { setSelectedStop(null); setSelectedBus(bus); setStopDirections(null); }}
          onDirectionsRequest={(stop) => { setSelectedBus(null); setSelectedStop(stop); void requestStopDirections(stop); }}
          height="390px"
          showLegend
        />

        {loadError && (
          <div className="inline-alert error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span>{loadError}</span>
            <button type="button" className="button button-secondary" onClick={() => void loadHomeData()}>
              Retry connection
            </button>
          </div>
        )}
        {userLocation && selectedStop && (
          <p className="map-guidance-note">
            {stopDirections?.stopId === selectedStop._id && stopDirections.distanceKm != null
              ? `Road route (${stopDirections.distanceSource}): ${stopDirections.distanceKm} km · ~${stopDirections.durationMins} min.`
              : 'Tap "Road directions" below for Google Routes road distance when configured, or open Google Maps turn-by-turn navigation.'}
          </p>
        )}

        <div className="passenger-location-results">
          <div className="nearby-stop-list">
            <div className="passenger-subhead">
              <strong>{userLocation ? 'Nearest stops (radial sort)' : 'Stops to explore'}</strong>
              {nearest && <span>Nearest match · {nearest.distanceKm.toFixed(1)} km straight-line</span>}
            </div>
            {displayStops.length ? (
              displayStops.map((stop) => (
                <button
                  type="button"
                  className={`nearby-stop-row ${selectedStop?._id === stop._id ? 'selected' : ''}`}
                  key={stop._id}
                  onClick={() => { setSelectedBus(null); setSelectedStop(stop); setStopDirections(null); }}
                >
                  <span className="nearby-stop-icon"><MapPin size={15} /></span>
                  <span className="nearby-stop-info">
                    <strong>{stop.name}</strong>
                    <small>{stop.city}{stop.mandal ? ` · ${stop.mandal}` : ''} · {stop.routeCodes?.slice(0, 3).join(', ') || 'Stop record'}</small>
                  </span>
                  <span className="nearby-stop-eta">
                    {stop.nextBuses?.length ? `~${stop.nextBuses[0].etaMinutes ?? '—'} min` : 'No active bus'}
                    <small>{stop.nextBuses?.length ? describeGpsSource(stop.nextBuses[0].gpsSource) : 'schedule data'}</small>
                  </span>
                </button>
              ))
            ) : (
              <div className="empty-state">
                {loadingHome
                  ? 'Loading stop records…'
                  : loadError
                    ? 'Stop records are temporarily unavailable. Use Retry above or search manually.'
                    : userLocation
                      ? 'No stop in the sample feed is within 60 km. Search manually or choose another place.'
                      : stops.length
                        ? 'Share your location to find nearby stops.'
                        : 'No stop records returned yet.'}
              </div>
            )}
          </div>

          {(selectedStop || selectedBus) && (
            <div className="passenger-selection-card">
              {selectedStop ? (
                <>
                  <span className="selection-kicker">SELECTED STOP</span>
                  <h3>{selectedStop.name}</h3>
                  <p>{selectedStop.city}{selectedStop.mandal ? ` · ${selectedStop.mandal}` : ''} · routes {selectedStop.routeCodes?.join(', ') || 'none linked'}</p>
                  <div className="selection-arrivals">
                    {selectedStop.nextBuses?.length ? (
                      selectedStop.nextBuses.slice(0, 3).map((bus) => {
                        const fresh = bus.trackingStatus ?? (bus.gpsSource === 'simulated' ? 'simulated' : 'unavailable');
                        return (
                          <div key={bus.busId}>
                            <strong>{bus.busNumber}</strong>
                            <span>
                              {bus.routeCode} · ~{bus.etaMinutes ?? '—'} min ·{' '}
                              <span className={`gps-badge ${freshnessBadgeClass(fresh)}`}>{describeFreshness(fresh)}</span>
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <span>No active bus is currently linked to this stop.</span>
                    )}
                  </div>
                  <div className="selection-card-actions">
                    <Link className="button button-secondary" to={`/passenger/stops?q=${encodeURIComponent(selectedStop.name)}`}>
                      Stop details
                    </Link>
                    <Link className="button button-primary" to={`/passenger/routes?from=${encodeURIComponent(selectedStop.name)}`}>
                      Plan from here
                    </Link>
                    {userLocation && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={directionsLoading}
                        onClick={() => void requestStopDirections(selectedStop)}
                      >
                        <Navigation size={13} /> {directionsLoading ? 'Routing…' : 'Road route'}
                      </button>
                    )}
                    {selectedStop.location && (
                      <a
                        className="button button-secondary"
                        href={`https://www.google.com/maps/dir/?api=1&destination=${selectedStop.location.lat},${selectedStop.location.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={13} /> Maps directions
                      </a>
                    )}
                    <Link
                      className="button button-secondary"
                      to={`/passenger/assistant?from=${encodeURIComponent(selectedStop.name)}&prompt=${encodeURIComponent(`Next buses and routes from ${selectedStop.name}`)}`}
                    >
                      <Bot size={13} /> Ask AI
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <span className="selection-kicker">
                    BUS DETAILS · {describeGpsSource(selectedBus.gpsSource).toUpperCase()} · {describeFreshness(selectedBus.trackingStatus ?? 'simulated')}
                  </span>
                  <h3>{selectedBus.busNumber}{selectedBus.registrationNumber ? ` (${selectedBus.registrationNumber})` : ''}</h3>
                  <p>{selectedBus.routeName} · {selectedBus.routeId}{selectedBus.serviceNumber ? ` · Service ${selectedBus.serviceNumber}` : ''}</p>
                  <div className="selection-arrivals">
                    <span>
                      Location: {selectedBus.trackingStatus !== 'unavailable' && Number.isFinite(selectedBus.location?.lat) && Number.isFinite(selectedBus.location?.lng)
                        ? `${selectedBus.location.lat.toFixed(4)}, ${selectedBus.location.lng.toFixed(4)}`
                        : 'Unavailable (no fresh GPS)'}
                    </span>
                    <span>Speed {selectedBus.speedKph ?? 0} km/h · ETA {selectedBus.etaMinutes != null ? `~${selectedBus.etaMinutes} min` : '—'}</span>
                    <span>
                      GPS update {(selectedBus.lastGpsAt || selectedBus.location?.updatedAt)
                        ? new Date(selectedBus.lastGpsAt || selectedBus.location?.updatedAt).toLocaleTimeString()
                        : 'not available'}
                    </span>
                  </div>
                  <div className="selection-card-actions">
                    <Link className="button button-primary" to={`/passenger/tracking?busId=${encodeURIComponent(selectedBus._id)}`}>
                      View bus tracking
                    </Link>
                    <Link
                      className="button button-secondary"
                      to={`/passenger/assistant?prompt=${encodeURIComponent(`Status and next stops for bus ${selectedBus.busNumber}`)}&busId=${encodeURIComponent(selectedBus._id)}`}
                    >
                      <Bot size={13} /> Ask AI
                    </Link>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="passenger-quick-actions">
        <div className="passenger-section-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" />QUICK ACTIONS</div>
            <h2>Choose what you need</h2>
          </div>
        </div>
        <div className="passenger-action-grid">
          {quickActions.map(({ label, detail, to, icon: Icon }) => (
            <Link className="passenger-action-card" to={to} key={to}>
              <span><Icon size={18} /></span>
              <strong>{label}</strong>
              <small>{detail}</small>
              <ArrowRight size={15} className="action-arrow" />
            </Link>
          ))}
        </div>
      </section>

      <section className="passenger-help-strip">
        <ShieldQuestion size={18} />
        <div>
          <strong>Need official APSRTC ticketing or verified 24x7 enquiry?</strong>
          <span>This platform clearly separates live/authorized GPS from simulated demo data; official OPRS bookings happen on APSRTC’s portal.</span>
        </div>
        <a href="https://apsrtc.ap.gov.in/" target="_blank" rel="noreferrer">
          Visit APSRTC official site <ArrowRight size={14} />
        </a>
      </section>
    </div>
  );
}

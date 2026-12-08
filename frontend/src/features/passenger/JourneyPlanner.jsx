import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpDown,
  Bot,
  BusFront,
  Calendar,
  Clock3,
  Compass,
  ExternalLink,
  IndianRupee,
  LocateFixed,
  MapPin,
  Mountain,
  Navigation,
  Repeat2,
  Search,
  ShieldCheck,
  TicketCheck,
} from 'lucide-react';
import PlaceAutocomplete from '../../components/PlaceAutocomplete.jsx';
import {
  computeRoadRoute,
  fetchFleet,
  fetchMapsConfig,
  fetchStops,
  readActiveToken,
  searchJourneys as searchJourneysApi,
  updatePassengerMe,
} from '../../lib/api.js';
import PassengerMap from './PassengerMap.jsx';
import {
  buildExternalGoogleMapsDirectionsUrl,
  buildFollowJourneyState,
  buildMultiLegPolylines,
  formatDistanceSourceLabel,
  formatFareRange,
  formatGpsBadge,
  nearestStops,
} from './passengerUtils.js';

const PADERU_QUICK_CORRIDORS = [
  { label: 'Paderu → Visakhapatnam', from: 'Paderu Bus Station', to: 'Visakhapatnam Railway Station' },
  { label: 'Paderu → Narsipatnam', from: 'Paderu Bus Station', to: 'Narsipatnam Bus Station' },
  { label: 'Paderu → Araku', from: 'Paderu Bus Station', to: 'Araku Bus Station' },
  { label: 'Paderu → Chintapalli', from: 'Paderu Bus Station', to: 'Chintapalli Bus Stand' },
  { label: 'Paderu → Vijayawada', from: 'Paderu Bus Station', to: 'Vijayawada Bus Station' },
  { label: 'Paderu → Rajamahendravaram', from: 'Paderu Bus Station', to: 'Rajamahendravaram Bus Station' },
];

const BUS_TYPE_OPTIONS = [
  { value: '', label: 'All service types' },
  { value: 'Pallevelugu', label: 'Pallevelugu' },
  { value: 'Express', label: 'Express' },
  { value: 'Ultra Deluxe', label: 'Ultra Deluxe' },
  { value: 'Super Luxury', label: 'Super Luxury' },
];

const SORT_OPTIONS = [
  { value: 'fastest', label: 'Fastest estimated time' },
  { value: 'fewest_transfers', label: 'Fewest transfers' },
  { value: 'lowest_fare', label: 'Lowest indicative fare' },
  { value: 'shortest_road', label: 'Shortest road distance' },
];

const TRAVEL_MODE_OPTIONS = [
  { value: 'DRIVE', label: 'Drive / Taxi' },
  { value: 'WALK', label: 'Walk to stop' },
  { value: 'TWO_WHEELER', label: 'Two-wheeler' },
];

function readFollowState() {
  try {
    return JSON.parse(localStorage.getItem('apsrtc.passenger.follow') || 'null');
  } catch {
    return null;
  }
}

export default function JourneyPlanner({ assistance = false }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const [from, setFrom] = useState(params.get('from') || '');
  const [to, setTo] = useState(params.get('to') || '');
  const [fromPlace, setFromPlace] = useState(null);
  const [toPlace, setToPlace] = useState(null);
  const [busType, setBusType] = useState(params.get('busType') || '');
  const [date, setDate] = useState(params.get('date') || '');
  const [sortBy, setSortBy] = useState(params.get('sortBy') || 'fastest');
  const [travelMode, setTravelMode] = useState(params.get('travelMode') || 'DRIVE');

  const [stops, setStops] = useState([]);
  const [buses, setBuses] = useState([]);
  const [mapsConfig, setMapsConfig] = useState(null);
  const [journeys, setJourneys] = useState({
    direct: [],
    alternatives: [],
    hubConnections: [],
    roadAlternatives: [],
  });
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [followSelection, setFollowSelection] = useState(readFollowState);
  const [userLocation, setUserLocation] = useState(null);
  const [locationHint, setLocationHint] = useState('');
  const [selected, setSelected] = useState(null);
  const [selectedRoadAltIndex, setSelectedRoadAltIndex] = useState(0);
  const [stationDirections, setStationDirections] = useState(null);

  useEffect(() => {
    fetchStops().then((payload) => setStops(payload.data ?? [])).catch(() => {});
    fetchFleet().then((payload) => setBuses(payload.data ?? [])).catch(() => {});
    fetchMapsConfig().then((payload) => setMapsConfig(payload.data ?? null)).catch(() => {});
  }, []);

  useEffect(() => {
    const queryFrom = params.get('from') || '';
    const queryTo = params.get('to') || '';
    const queryBusType = params.get('busType') || '';
    const queryDate = params.get('date') || '';
    const querySortBy = params.get('sortBy') || 'fastest';
    const queryTravelMode = params.get('travelMode') || 'DRIVE';
    const qFromLat = params.get('fromLat');
    const qFromLng = params.get('fromLng');
    const qToLat = params.get('toLat');
    const qToLng = params.get('toLng');
    const qFromPlaceId = params.get('fromPlaceId') || '';
    const qToPlaceId = params.get('toPlaceId') || '';

    setFrom(queryFrom);
    setTo(queryTo);
    setBusType(queryBusType);
    setDate(queryDate);
    setSortBy(querySortBy);
    setTravelMode(queryTravelMode);

    if (!queryFrom || !queryTo) {
      setJourneys({ direct: [], alternatives: [], hubConnections: [], roadAlternatives: [] });
      setLoading(false);
      return undefined;
    }

    let current = true;
    setLoading(true);
    setError('');
    setNotice('');
    setStationDirections(null);

    searchJourneysApi({
      from: queryFrom,
      to: queryTo,
      fromLat: qFromLat,
      fromLng: qFromLng,
      toLat: qToLat,
      toLng: qToLng,
      fromPlaceId: qFromPlaceId,
      toPlaceId: qToPlaceId,
      busType: queryBusType,
      date: queryDate,
      sortBy: querySortBy,
      travelMode: queryTravelMode,
      maxTransfers: 2,
    })
      .then((payload) => {
        if (!current) return;
        const direct = payload.direct ?? [];
        const alternatives = payload.alternatives ?? [];
        const hubConnections = payload.hubConnections ?? [];
        const roadAlternatives = payload.roadAlternatives ?? [];
        setJourneys({ direct, alternatives, hubConnections, roadAlternatives });
        setMeta(payload.meta ?? null);
        setSelectedRoadAltIndex(0);
        if (!(direct.length || alternatives.length || hubConnections.length || roadAlternatives.length)) {
          setNotice(
            'No matching path exists in the current APSRTC dataset. No service has been invented. Try Paderu to Visakhapatnam, Narsipatnam, Araku, or Vijayawada.'
          );
        }
      })
      .catch((requestError) => {
        if (!current) return;
        setJourneys({ direct: [], alternatives: [], hubConnections: [], roadAlternatives: [] });
        setError(`${requestError.message}. Start the backend to search current records.`);
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
    };
  }, [params]);

  function useLocation() {
    setLocationHint('');
    if (!navigator.geolocation) {
      setLocationHint('Location is unavailable here. Enter a starting place manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location = { lat: position.coords.latitude, lng: position.coords.longitude };
        setUserLocation(location);
        const stop = nearestStops(stops, location, 1, 80)[0];
        if (stop) {
          setFrom(stop.name);
          setFromPlace({ label: stop.name, lat: stop.location.lat, lng: stop.location.lng, stop });
          setLocationHint(
            `Using nearest mapped stop ${stop.name} (${stop.radialSortKm.toFixed(1)} km radial sort; actual road distance computed on search when Google Maps is configured).`
          );
        } else {
          setFromPlace({ label: 'My current location', lat: location.lat, lng: location.lng });
          setFrom('My current location');
          setLocationHint('Captured GPS coordinates; nearest boarding stop will be resolved on search.');
        }
      },
      () => setLocationHint('Location permission was not granted. Enter a starting place manually.'),
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 }
    );
  }

  function normalizePlace(place) {
    return place.trim().toLocaleLowerCase('en-IN');
  }

  function swapOriginDestination() {
    setFrom(to);
    setTo(from);
    setFromPlace(toPlace);
    setToPlace(fromPlace);
  }

  function buildSearchParams({
    originText,
    destText,
    originMeta = fromPlace,
    destMeta = toPlace,
  }) {
    const next = {
      from: originText,
      to: destText,
      ...(busType ? { busType } : {}),
      ...(date ? { date } : {}),
      ...(sortBy && sortBy !== 'fastest' ? { sortBy } : {}),
      ...(travelMode && travelMode !== 'DRIVE' ? { travelMode } : {}),
    };
    if (originMeta && Number.isFinite(originMeta.lat) && Number.isFinite(originMeta.lng)) {
      next.fromLat = originMeta.lat;
      next.fromLng = originMeta.lng;
    }
    if (originMeta?.placeId) next.fromPlaceId = originMeta.placeId;
    if (destMeta && Number.isFinite(destMeta.lat) && Number.isFinite(destMeta.lng)) {
      next.toLat = destMeta.lat;
      next.toLng = destMeta.lng;
    }
    if (destMeta?.placeId) next.toPlaceId = destMeta.placeId;
    return next;
  }

  function applyQuickCorridor(corridor) {
    setSelected(null);
    setError('');
    setNotice('');
    setFromPlace(null);
    setToPlace(null);
    setParams(
      buildSearchParams({
        originText: corridor.from,
        destText: corridor.to,
        originMeta: null,
        destMeta: null,
      }),
      { replace: true }
    );
  }

  function search(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSelected(null);
    const trimmedFrom = from.trim();
    const trimmedTo = to.trim();
    if (!trimmedFrom || !trimmedTo) {
      setError('Enter both origin and destination.');
      return;
    }
    if (normalizePlace(trimmedFrom) === normalizePlace(trimmedTo)) {
      setJourneys({ direct: [], alternatives: [], hubConnections: [], roadAlternatives: [] });
      setError('Choose two different places for a journey.');
      return;
    }
    setParams(buildSearchParams({ originText: trimmedFrom, destText: trimmedTo }), { replace: true });
  }

  async function navigateToBoardingStation(segment) {
    const destStop = segment?.toLocation ? segment.fromLocation ?? segment.toLocation : null;
    const stopRecord = stops.find((s) => s.name === segment?.from) ?? null;
    const targetLocation = stopRecord?.location ?? segment?.fromLocation ?? destStop;
    const targetLabel = segment?.from || 'Boarding station';
    const originPoint = userLocation ?? (Number.isFinite(fromPlace?.lat) ? fromPlace : null);

    if (!originPoint || !targetLocation) {
      const url = buildExternalGoogleMapsDirectionsUrl({
        origin: originPoint ?? from,
        destination: targetLabel,
        travelMode,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    try {
      const res = await computeRoadRoute({
        origin: originPoint,
        destination: targetLocation,
        travelMode,
        alternatives: false,
      });
      setStationDirections({
        targetLabel,
        ...res.data,
      });
    } catch {
      setStationDirections({
        targetLabel,
        available: false,
        distanceSource: 'unavailable-google-maps-error',
        path: [],
        steps: [],
        googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
          origin: originPoint,
          destination: targetLocation,
          travelMode,
        }),
      });
    }
  }

  function follow(journey) {
    const state = buildFollowJourneyState({ journey, origin: from, destination: to });
    if (!state) {
      setNotice('No active bus is available for this route yet. You can still review its stops and map path.');
      return;
    }
    localStorage.setItem('apsrtc.passenger.follow', JSON.stringify(state));
    if (readActiveToken('passenger')) {
      void updatePassengerMe({ activeFollowPlan: state }).catch(() => {});
    }
    setFollowSelection(state);
    setNotice(`Saved journey with ${state.busNumber}.`);
    navigate(`/passenger/follow-journey?busId=${encodeURIComponent(state.busId)}`);
  }

  function journeyCard(journey, index, kind = 'direct') {
    const key = `${kind}-${index}`;
    const activeBus = journey.segments.find((segment) => segment.activeBus)?.activeBus;
    const transferCount = journey.transferCount ?? Math.max(0, journey.segments.length - 1);
    const isTransfer = transferCount > 0;
    const polylines = buildMultiLegPolylines(journey);
    const firstRouteCode = journey.segments[0]?.routeCode ?? journey.segments[0]?.route?.code ?? '';

    const badgeText =
      transferCount === 0
        ? 'DIRECT ROUTE'
        : transferCount === 1
          ? '1 TRANSFER · CONNECTION'
          : `${transferCount} TRANSFERS · HUB CONNECTION`;

    const roadAltOverlays = (journeys.roadAlternatives ?? []).map((alt, altIdx) => ({
      id: `road-alt-${alt.index ?? altIdx}`,
      label: `${alt.summary || 'Road option'} (${alt.distanceKm} km · ${alt.durationMins} min)`,
      positions: alt.path ?? [],
      path: alt.path ?? [],
      selected: altIdx === selectedRoadAltIndex,
    }));

    return (
      <article className={`journey-result-card ${selected === key ? 'selected' : ''}`} key={key}>
        <div className="journey-card-top">
          <div>
            <span className={`journey-type ${isTransfer ? 'transfer' : ''}`}>{badgeText}</span>
            <h3>
              {journey.segments[0]?.from ?? from} <ArrowRight size={15} /> {journey.segments.at(-1)?.to ?? to}
            </h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
            <strong className="journey-duration">
              <Clock3 size={15} /> ~{journey.durationMins} min
              {journey.roadDistanceKm != null ? ` · ${journey.roadDistanceKm} km` : ''}
            </strong>
            <small style={{ color: '#475569', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <IndianRupee size={12} /> {formatFareRange(journey.indicativeFareInr)}
            </small>
            <small style={{ color: '#0f766e', fontSize: '11px' }}>
              Distance: {formatDistanceSourceLabel(journey.distanceSource)}
            </small>
          </div>
        </div>

        {(journey.originAccess || journey.destinationAccess) && (
          <div className="passenger-inline-message" style={{ marginBottom: '10px' }}>
            {journey.originAccess && (
              <div>
                Nearest boarding stop to <strong>{journey.originAccess.requestedLabel}</strong>:{' '}
                <strong>{journey.originAccess.stopName}</strong> (
                {journey.originAccess.roadDistanceKm != null
                  ? `${journey.originAccess.roadDistanceKm} km by road · ~${journey.originAccess.durationMins} min`
                  : `${journey.originAccess.radialSortKm} km radial sort · Google Routes key required for exact road distance`}
                )
              </div>
            )}
            {journey.destinationAccess && (
              <div>
                Nearest alighting stop to <strong>{journey.destinationAccess.requestedLabel}</strong>:{' '}
                <strong>{journey.destinationAccess.stopName}</strong> (
                {journey.destinationAccess.roadDistanceKm != null
                  ? `${journey.destinationAccess.roadDistanceKm} km by road · ~${journey.destinationAccess.durationMins} min`
                  : `${journey.destinationAccess.radialSortKm} km radial sort · Google Routes key required for exact road distance`}
                )
              </div>
            )}
          </div>
        )}

        <div className="journey-segments">
          {journey.segments.map((segment, segmentIndex) => {
            const busBadge = segment.activeBus ? formatGpsBadge(segment.activeBus) : null;
            return (
              <div className="journey-segment" key={`${segment.routeCode ?? segment.route?.code}-${segmentIndex}`}>
                <span className="segment-marker">{segmentIndex + 1}</span>
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <strong>{segment.routeName ?? segment.route?.name}</strong>
                    {segment.isGhat && (
                      <span className="status-pill delayed" style={{ fontSize: '11px', padding: '1px 8px' }}>
                        <Mountain size={11} /> Ghat route
                      </span>
                    )}
                    {segment.serviceType && (
                      <span className="status-pill on-time" style={{ fontSize: '11px', padding: '1px 8px' }}>
                        {segment.serviceType}
                      </span>
                    )}
                    <span className="status-pill" style={{ fontSize: '11px', padding: '1px 8px', background: '#f1f5f9', color: '#334155' }}>
                      {formatDistanceSourceLabel(segment.distanceSource)}
                    </span>
                  </div>
                  <small>
                    {segment.from} → {segment.to} · {segment.stops.length} stops
                    {segment.roadDistanceKm != null ? ` · ~${segment.roadDistanceKm} km road/corridor` : ''}
                    {segment.depotName ? ` · ${segment.depotName}` : ''}
                  </small>
                  <small>Stops: {segment.stops.join(' → ')}</small>
                  <small>
                    Estimated leg ~{segment.estimatedDurationMins} min · {formatFareRange(segment.indicativeFareInr)}
                  </small>
                  {segment.operatingWindowNote && (
                    <small style={{ color: '#92400e' }}>{segment.operatingWindowNote}</small>
                  )}
                  {segment.activeBus ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                      <small>
                        <strong>{segment.activeBus.busNumber}</strong>
                        {segment.activeBus.registrationNumber ? ` (${segment.activeBus.registrationNumber})` : ''}
                        {segment.activeBus.serviceNumber ? ` · Service ${segment.activeBus.serviceNumber}` : ''}
                        {` · ${busBadge?.text ?? segment.activeBus.trackingStatus}`}
                        {segment.activeBus.etaMinutes != null ? ` · ETA ~${segment.activeBus.etaMinutes} min` : ''}
                      </small>
                      <Link
                        className="button button-secondary"
                        style={{ fontSize: '11px', padding: '3px 8px' }}
                        to={`/passenger/tracking?busId=${encodeURIComponent(segment.activeBus.busId)}`}
                      >
                        <Compass size={12} /> Track live
                      </Link>
                    </div>
                  ) : (
                    <small>No active bus reporting on this segment right now.</small>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {isTransfer && (
          <div className="transfer-note">
            <Repeat2 size={14} /> Transfer at{' '}
            <strong>
              {journey.transferStops ? journey.transferStops.join(' → ') : journey.transferStop}
            </strong>
            {' '}· wait ~{journey.transferWaitMins} min ({journey.waitBasis === 'schedule-matched' ? 'Schedule-matched' : 'Indicative buffer'}).{' '}
            {journey.transferWaitNote}
          </div>
        )}

        <div className="journey-card-foot">
          <span>Official OPRS 4-digit service numbers &amp; exact timetables must be confirmed on apsrtconline.in.</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setSelected(selected === key ? null : key)}
            >
              <MapPin size={14} />
              {selected === key ? 'Hide map' : 'Show route'}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => navigateToBoardingStation(journey.segments[0])}
            >
              <Navigation size={14} />
              Navigate to station
            </button>
            <Link
              className="button button-secondary"
              to={`/passenger/reservations?route=${encodeURIComponent(firstRouteCode)}`}
            >
              <TicketCheck size={14} />
              Book demo seat
            </Link>
            <button
              className="button button-primary"
              type="button"
              onClick={() => follow(journey)}
              disabled={!activeBus}
            >
              <BusFront size={14} />
              Follow journey
            </button>
          </div>
        </div>

        {selected === key && (
          <div className="journey-map-wrap">
            <PassengerMap
              stops={stops}
              buses={buses}
              userLocation={userLocation}
              polylines={polylines}
              routeAlternatives={roadAltOverlays}
              directionsPolyline={stationDirections?.path?.length >= 2 ? stationDirections.path : null}
              height="300px"
            />
            <small>
              {polylines.length > 1
                ? `Map shows all ${polylines.length} APSRTC legs in distinct colors.`
                : 'Map shows the selected corridor polyline.'}
              {roadAltOverlays.length > 0 ? ` Plus ${roadAltOverlays.length} Google road route options.` : ''}
            </small>
          </div>
        )}
      </article>
    );
  }

  const totalResults =
    journeys.direct.length + journeys.alternatives.length + (journeys.hubConnections?.length ?? 0);

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PASSENGER JOURNEY PLANNER
          </div>
          <h1>{assistance ? 'Journey assistance' : 'Search routes & road distances'}</h1>
          <p>
            Search APSRTC corridors, Paderu ASR routes, connecting hubs, and Google Maps road alternatives.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Link
            className="button button-secondary"
            to={`/passenger/assistant${from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : ''}`}
          >
            <Bot size={14} /> Ask AI Assistant
          </Link>
          <Link className="button button-secondary" to="/passenger/station-guide">
            Paderu Station Guide <ArrowRight size={14} />
          </Link>
          {followSelection && (
            <Link className="button button-secondary" to="/passenger/follow-journey">
              Resume followed journey <ArrowRight size={14} />
            </Link>
          )}
        </div>
      </div>

      <div className="demo-banner">
        <div className="demo-banner-icon">
          <ShieldCheck size={16} />
        </div>
        <div>
          <strong>
            {mapsConfig?.serverRoutesEnabled
              ? 'Google Routes API road routing active'
              : 'Corridor-polyline mode (Google Routes server key not configured)'}
          </strong>
          <span>
            {meta?.unverifiedSchedulesNote ??
              'Official 4-digit OPRS service numbers, live seat inventory, and official tariffs must be confirmed on apsrtconline.in.'}
          </span>
        </div>
      </div>

      <section className="passenger-planner-panel panel">
        <form className="passenger-planner-form" onSubmit={search}>
          <label className="journey-field">
            <span>FROM (STOP, TOWN OR PLACE)</span>
            <PlaceAutocomplete
              value={from}
              onChange={(val) => {
                setFrom(val);
                setFromPlace(null);
              }}
              onSelect={(item) => {
                setFrom(item.label);
                setFromPlace(item);
              }}
              stops={stops}
              userLocation={userLocation}
              placeholder="City, station, mandal or landmark (e.g. Paderu)"
              required
            />
          </label>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button className="planner-locate" type="button" onClick={useLocation}>
              <LocateFixed size={15} />
              Use my location
            </button>
            <button
              className="planner-locate"
              type="button"
              onClick={swapOriginDestination}
              title="Swap origin and destination"
            >
              <ArrowUpDown size={15} />
              Swap
            </button>
          </div>

          <label className="journey-field">
            <span>TO (STOP, TOWN OR PLACE)</span>
            <PlaceAutocomplete
              value={to}
              onChange={(val) => {
                setTo(val);
                setToPlace(null);
              }}
              onSelect={(item) => {
                setTo(item.label);
                setToPlace(item);
              }}
              stops={stops}
              userLocation={userLocation}
              placeholder="Destination (e.g. Visakhapatnam, Narsipatnam)"
              required
            />
          </label>

          <label className="journey-field">
            <span>SERVICE TYPE</span>
            <select value={busType} onChange={(event) => setBusType(event.target.value)}>
              {BUS_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="journey-field">
            <span>SORT BY</span>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="journey-field">
            <span>STATION ACCESS MODE</span>
            <select value={travelMode} onChange={(event) => setTravelMode(event.target.value)}>
              {TRAVEL_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="journey-field">
            <span>JOURNEY DATE</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Calendar size={14} />
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </div>
          </label>

          <button className="button button-primary" type="submit" disabled={loading}>
            <Search size={15} />
            {loading ? 'Searching routes…' : 'Find journeys'}
          </button>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
          <span style={{ fontSize: '12px', color: '#64748b', alignSelf: 'center' }}>Paderu quick searches:</span>
          {PADERU_QUICK_CORRIDORS.map((corridor) => (
            <button
              key={corridor.label}
              type="button"
              className="button button-secondary"
              style={{ fontSize: '12px', padding: '5px 10px' }}
              onClick={() => applyQuickCorridor(corridor)}
            >
              {corridor.label}
            </button>
          ))}
        </div>

        {locationHint && <div className="passenger-inline-message">{locationHint}</div>}
        {error && <div className="inline-alert error">{error}</div>}
        {notice && <div className="inline-alert success">{notice}</div>}

        {stationDirections && (
          <div className="passenger-inline-message" style={{ marginTop: '10px' }}>
            <strong>Directions to {stationDirections.targetLabel}: </strong>
            {stationDirections.available ? (
              <span>
                {stationDirections.distanceKm} km by road · ~{stationDirections.durationMins} min (
                {formatDistanceSourceLabel(stationDirections.distanceSource)}).
              </span>
            ) : (
              <span>
                Server road routing unavailable ({stationDirections.distanceSource}).{' '}
                <a
                  href={stationDirections.googleMapsDirectionsUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  Open in Google Maps <ExternalLink size={12} />
                </a>
              </span>
            )}
          </div>
        )}

        {totalResults > 0 && (
          <div className="journey-results">
            <div className="journey-results-heading">
              <div>
                <h2>Journey options{date ? ` · ${date}` : ''}</h2>
                <p>Select a journey to preview polylines, road distances, and live GPS-tracked buses.</p>
              </div>
              <span>
                {journeys.direct.length} direct · {journeys.alternatives.length} 1-transfer ·{' '}
                {journeys.hubConnections?.length ?? 0} hub connections
              </span>
            </div>

            {journeys.direct.map((journey, index) => journeyCard(journey, index, 'direct'))}

            {journeys.alternatives.length > 0 && (
              <>
                <h3 className="journey-subheading">1-transfer connections</h3>
                {journeys.alternatives.map((journey, index) => journeyCard(journey, index, 'alt'))}
              </>
            )}

            {journeys.hubConnections?.length > 0 && (
              <>
                <h3 className="journey-subheading">2-transfer hub connections</h3>
                {journeys.hubConnections.map((journey, index) => journeyCard(journey, index, 'hub'))}
              </>
            )}
          </div>
        )}

        {journeys.roadAlternatives?.length > 0 && (
          <div className="journey-results" style={{ marginTop: '18px' }}>
            <div className="journey-results-heading">
              <div>
                <h2>Google Maps Road Alternatives</h2>
                <p>Live road paths returned by Google Routes API for comparison.</p>
              </div>
              <span>{journeys.roadAlternatives.length} road routes</span>
            </div>
            <div style={{ display: 'grid', gap: '10px' }}>
              {journeys.roadAlternatives.map((alt, idx) => (
                <div
                  key={`alt-road-${alt.index ?? idx}`}
                  className={`journey-result-card ${selectedRoadAltIndex === idx ? 'selected' : ''}`}
                  style={{ padding: '12px 14px' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <strong>{alt.summary || `Road route ${idx + 1}`}</strong>
                      <div style={{ fontSize: '12px', color: '#475569' }}>
                        {alt.distanceKm} km · ~{alt.durationMins} min · {alt.steps?.length ?? 0} navigation steps ·{' '}
                        {formatDistanceSourceLabel(alt.distanceSource)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => setSelectedRoadAltIndex(idx)}
                      >
                        Highlight on map
                      </button>
                      {alt.googleMapsDirectionsUrl && (
                        <a
                          className="button button-secondary"
                          href={alt.googleMapsDirectionsUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Google Maps <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {meta?.googleMapsDirectionsUrl && (
          <div style={{ marginTop: '12px', fontSize: '13px' }}>
            <a
              href={meta.googleMapsDirectionsUrl}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <Navigation size={14} /> Open road directions in Google Maps <ExternalLink size={12} />
            </a>
          </div>
        )}
      </section>

      <p className="module-note">
        <ShieldCheck size={15} />
        For official APSRTC timetables, exact stage fares, and live ticket reservations, verify on{' '}
        <a href="https://www.apsrtconline.in" target="_blank" rel="noreferrer">
          apsrtconline.in
        </a>{' '}
        or call Paderu Bus Station Enquiry (9491016325).
      </p>
    </div>
  );
}

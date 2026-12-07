import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Search,
  TrainFront,
} from 'lucide-react';
import PlaceAutocomplete from '../../components/PlaceAutocomplete.jsx';
import { computeRoadRoute, fetchStops } from '../../lib/api.js';
import PassengerMap from './PassengerMap.jsx';
import {
  buildExternalGoogleMapsDirectionsUrl,
  formatDistanceSourceLabel,
  formatGpsBadge,
  nearestStops,
} from './passengerUtils.js';

const TRAVEL_MODES = [
  { value: 'WALK', label: 'Walk' },
  { value: 'DRIVE', label: 'Drive' },
  { value: 'TWO_WHEELER', label: 'Two-wheeler' },
];

export default function StopExplorer({ stationGuide = false }) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [mandal, setMandal] = useState(params.get('mandal') || '');
  const [district, setDistrict] = useState(params.get('district') || '');
  const [stops, setStops] = useState([]);
  const [allStopsCatalog, setAllStopsCatalog] = useState([]);
  const [userLocation, setUserLocation] = useState(null);
  const [selectedStop, setSelectedStop] = useState(null);
  const [travelMode, setTravelMode] = useState('DRIVE');
  const [directions, setDirections] = useState(null);
  const [directionsLoading, setDirectionsLoading] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (search = '', locationOverride = null, mandalFilter = '', districtFilter = '') => {
    setLoading(true);
    setError('');
    try {
      const requestParams = {};
      if (search.trim()) requestParams.q = search.trim();
      if (mandalFilter) requestParams.mandal = mandalFilter;
      if (districtFilter) requestParams.district = districtFilter;
      if (locationOverride) {
        requestParams.lat = locationOverride.lat;
        requestParams.lng = locationOverride.lng;
        requestParams.radiusKm = 80;
      }
      const result = await fetchStops(requestParams);
      const list = result.data ?? [];
      setStops(list);
      if (!search.trim() && !mandalFilter && !districtFilter && !locationOverride) {
        setAllStopsCatalog(list);
      }
    } catch (requestError) {
      setError(`${requestError.message}. Start the backend to load stop records.`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialQuery = params.get('q') || '';
    const initialMandal = params.get('mandal') || '';
    const initialDistrict = params.get('district') || '';
    setQuery(initialQuery);
    setMandal(initialMandal);
    setDistrict(initialDistrict);
    void load(initialQuery, null, initialMandal, initialDistrict);
  }, [params, load]);

  const mandalOptions = useMemo(
    () => [...new Set((allStopsCatalog.length ? allStopsCatalog : stops).map((s) => s.mandal).filter(Boolean))].sort(),
    [allStopsCatalog, stops]
  );

  const districtOptions = useMemo(
    () => [...new Set((allStopsCatalog.length ? allStopsCatalog : stops).map((s) => s.district).filter(Boolean))].sort(),
    [allStopsCatalog, stops]
  );

  const sorted = useMemo(
    () => (userLocation ? nearestStops(stops, userLocation, 50, 80) : stops),
    [stops, userLocation]
  );

  const requestStationDirections = useCallback(
    async (stop, originOverride = null) => {
      if (!stop?.location) return;
      const origin = originOverride ?? userLocation;
      setSelectedStop(stop);
      if (!origin) {
        setDirections({
          available: false,
          distanceSource: 'origin-location-needed',
          path: [],
          steps: [],
          googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
            destination: stop.location,
            travelMode,
          }),
        });
        return;
      }
      setDirectionsLoading(true);
      try {
        const res = await computeRoadRoute({
          origin,
          destination: stop.location,
          travelMode,
          alternatives: false,
        });
        setDirections(res.data ?? null);
      } catch {
        setDirections({
          available: false,
          distanceSource: 'unavailable-google-maps-error',
          path: [],
          steps: [],
          googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
            origin,
            destination: stop.location,
            travelMode,
          }),
        });
      } finally {
        setDirectionsLoading(false);
      }
    },
    [userLocation, travelMode]
  );

  function locate() {
    setError('');
    if (!navigator.geolocation) {
      setError('Location is unavailable. Search by stop, city, mandal or station instead.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const loc = { lat: position.coords.latitude, lng: position.coords.longitude };
        setUserLocation(loc);
        setQuery('');
        setMandal('');
        setDistrict('');
        void load('', loc, '', '');
      },
      () => setError('Location permission was not granted. Manual search is still available.'),
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 }
    );
  }

  function submitSearch(event) {
    event.preventDefault();
    const trimmed = query.trim();
    setSelectedStop(null);
    setDirections(null);
    const nextParams = {};
    if (trimmed) nextParams.q = trimmed;
    if (mandal) nextParams.mandal = mandal;
    if (district) nextParams.district = district;
    setParams(nextParams, { replace: true });
    void load(trimmed, userLocation, mandal, district);
  }

  const nearest = sorted.slice(0, 12);
  const mapFocus = selectedStop?.location;
  const title = stationGuide ? 'Bus station guide' : 'Find nearby bus stops & navigate';

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PASSENGER INFORMATION
          </div>
          <h1>{title}</h1>
          <p>
            Search mapped APSRTC stops across Andhra Pradesh &amp; Paderu ASR mandals, sort by radial distance, and
            get road navigation to any station.
          </p>
        </div>
        <Link className="button button-secondary" to="/passenger/station-guide">
          Open Paderu Station Guide <ArrowRight size={14} />
        </Link>
      </div>

      <div className="demo-banner">
        <div className="demo-banner-icon">
          <MapPin size={16} />
        </div>
        <div>
          <strong>Radial stop sorting vs road navigation</strong>
          <span>
            Nearby stop sorting uses radial coordinates (`radial sort`). Turn-by-turn road distance uses Google Routes
            API when configured, or opens Google Maps directly.
          </span>
        </div>
      </div>

      <section className="stop-explorer panel">
        <div className="stop-search-row">
          <form onSubmit={submitSearch}>
            <label className="journey-field">
              <span>{stationGuide ? 'SEARCH STATION OR CITY' : 'SEARCH STOP, CITY, MANDAL OR PLACE'}</span>
              <PlaceAutocomplete
                value={query}
                onChange={setQuery}
                onSelect={(item) => {
                  setQuery(item.label);
                  if (item.stop) {
                    setSelectedStop(item.stop);
                  } else if (Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
                    const loc = { lat: item.lat, lng: item.lng };
                    setUserLocation(loc);
                    void load('', loc, mandal, district);
                  }
                }}
                stops={allStopsCatalog.length ? allStopsCatalog : stops}
                userLocation={userLocation}
                placeholder="e.g. Paderu, Chintapalli, Narsipatnam, RTC Complex"
              />
            </label>

            <label className="journey-field" style={{ minWidth: '150px' }}>
              <span>DISTRICT</span>
              <select value={district} onChange={(event) => setDistrict(event.target.value)}>
                <option value="">All districts</option>
                {districtOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>

            <label className="journey-field" style={{ minWidth: '150px' }}>
              <span>MANDAL</span>
              <select value={mandal} onChange={(event) => setMandal(event.target.value)}>
                <option value="">All mandals</option>
                {mandalOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <button className="button button-primary" type="submit">
              <Search size={15} />
              Search
            </button>
          </form>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="journey-field" style={{ minWidth: '120px' }}>
              <span>MODE</span>
              <select value={travelMode} onChange={(event) => setTravelMode(event.target.value)}>
                {TRAVEL_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="button button-secondary" type="button" onClick={locate}>
              <LocateFixed size={15} />
              Use my location
            </button>
          </div>
        </div>

        {error && <div className="inline-alert error">{error}</div>}

        <div className="stop-explorer-grid">
          <PassengerMap
            stops={stops}
            userLocation={userLocation}
            focusLocation={mapFocus}
            guideToStop={selectedStop}
            directionsPolyline={directions?.path?.length >= 2 ? directions.path : null}
            onSelectStop={(stop) => {
              setSelectedStop(stop);
              setDirections(null);
            }}
            onDirectionsRequest={(stop) => void requestStationDirections(stop)}
            height="460px"
          />

          <div className="stop-results-panel">
            <div className="passenger-subhead">
              <strong>{userLocation ? 'Closest stops (radial sort)' : 'Matching stops'}</strong>
              <span>
                {sorted.length} result{sorted.length === 1 ? '' : 's'}
              </span>
            </div>

            {loading && <div className="loading-row">Loading stop records…</div>}

            {!loading && !nearest.length && (
              <div className="empty-state">
                <TrainFront size={20} />
                <strong>No matching stop records</strong>
                <span>Try Paderu, Narsipatnam, Araku, Chintapalli, or Visakhapatnam.</span>
              </div>
            )}

            {nearest.map((stop) => (
              <button
                key={stop._id}
                type="button"
                className={`stop-result-row ${selectedStop?._id === stop._id ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedStop(stop);
                  setDirections(null);
                }}
              >
                <span className="nearby-stop-icon">
                  <MapPin size={15} />
                </span>
                <span className="nearby-stop-info">
                  <strong>
                    {stop.name} {stop.isHub ? '· Hub' : ''}
                  </strong>
                  <small>
                    {stop.city}
                    {stop.mandal ? ` · ${stop.mandal} mandal` : ''} · {stop.code} · routes{' '}
                    {stop.routeCodes?.join(', ') || 'none'}
                  </small>
                  {stop.nextBuses?.slice(0, 2).map((bus) => {
                    const badge = formatGpsBadge(bus);
                    return (
                      <small className="stop-bus-eta" key={bus.busId}>
                        {bus.busNumber} · {bus.etaMinutes != null ? `~${bus.etaMinutes} min` : 'stopped'} · {badge.text}
                      </small>
                    );
                  })}
                </span>
                {stop.distanceKm != null && (
                  <span className="stop-distance" title="Radial sort distance">
                    {stop.distanceKm.toFixed(1)} km (radial)
                  </span>
                )}
              </button>
            ))}

            {selectedStop && (
              <div className="stop-detail-card">
                <span className="selection-kicker">
                  {selectedStop.isHub ? 'REGIONAL HUB · MAPPED STOP' : 'SELECTED MAPPED STOP'}
                </span>
                <h2>{selectedStop.name}</h2>
                <p>
                  {selectedStop.city}
                  {selectedStop.mandal ? `, ${selectedStop.mandal} mandal` : ''}
                  {selectedStop.district ? `, ${selectedStop.district}` : ''} · code {selectedStop.code}
                </p>

                {selectedStop.enquiryPhone && (
                  <p style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Phone size={13} /> Enquiry: <strong>{selectedStop.enquiryPhone}</strong>
                  </p>
                )}

                <strong>Linked routes</strong>
                <span>
                  {selectedStop.routeCodes?.length
                    ? selectedStop.routeCodes.join(', ')
                    : 'No route linked in current dataset.'}
                </span>

                {selectedStop.facilities?.length > 0 && (
                  <>
                    <strong>Station / stop notes</strong>
                    <span>{selectedStop.facilities.join(' · ')}</span>
                  </>
                )}

                <strong>Approaching buses</strong>
                {selectedStop.nextBuses?.length ? (
                  selectedStop.nextBuses.map((bus) => {
                    const badge = formatGpsBadge(bus);
                    return (
                      <div key={bus.busId} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                        <span>
                          {bus.busNumber} · {bus.routeCode} ·{' '}
                          {bus.etaMinutes != null ? `~${bus.etaMinutes} min` : 'stationary'} · {badge.text}
                        </span>
                        <Link
                          className="button button-secondary"
                          style={{ fontSize: '11px', padding: '2px 8px' }}
                          to={`/passenger/tracking?busId=${encodeURIComponent(bus.busId)}`}
                        >
                          <Compass size={11} /> Track
                        </Link>
                      </div>
                    );
                  })
                ) : (
                  <span>No active bus approaching this stop right now.</span>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void requestStationDirections(selectedStop)}
                    disabled={directionsLoading}
                  >
                    <Navigation size={13} />
                    {directionsLoading ? 'Calculating route…' : 'Navigate to station'}
                  </button>
                  <Link
                    className="button button-secondary"
                    to={`/passenger/routes?from=${encodeURIComponent(selectedStop.name)}`}
                  >
                    Plan from here <ArrowRight size={13} />
                  </Link>
                  <Link
                    className="button button-secondary"
                    to={`/passenger/routes?to=${encodeURIComponent(selectedStop.name)}`}
                  >
                    Plan to here <ArrowRight size={13} />
                  </Link>
                </div>

                {directions && (
                  <div className="passenger-inline-message" style={{ marginTop: '10px' }}>
                    {directions.available ? (
                      <div>
                        <strong>
                          {directions.distanceKm} km road ({travelMode.toLowerCase()}) · ~{directions.durationMins} min
                        </strong>{' '}
                        <span>({formatDistanceSourceLabel(directions.distanceSource)})</span>
                        {directions.steps?.length > 0 && (
                          <ol style={{ margin: '6px 0 0 18px', padding: 0, fontSize: '12px' }}>
                            {directions.steps.slice(0, 6).map((step, i) => (
                              <li key={i}>
                                {step.instruction || 'Continue'}{' '}
                                {step.distanceMeters ? `(${Math.round(step.distanceMeters)} m)` : ''}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    ) : (
                      <div>
                        {directions.distanceSource === 'origin-location-needed'
                          ? 'Share browser location ("Use my location") for in-app road routing, or open Google Maps directly.'
                          : `Road turn-by-turn unavailable (${directions.distanceSource}).`}
                      </div>
                    )}
                    <a
                      href={
                        directions.googleMapsDirectionsUrl ||
                        buildExternalGoogleMapsDirectionsUrl({
                          origin: userLocation,
                          destination: selectedStop.location,
                          travelMode,
                        })
                      }
                      target="_blank"
                      rel="noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '6px' }}
                    >
                      Open in Google Maps <ExternalLink size={12} />
                    </a>
                  </div>
                )}

                <div className="passenger-inline-message">
                  Official timetables and platform assignments are not bundled; confirm live departures on
                  apsrtconline.in.
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

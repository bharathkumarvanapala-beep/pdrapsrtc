import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Compass,
  ExternalLink,
  LocateFixed,
  MapPin,
  Mountain,
  Navigation,
  Phone,
  Route,
  ShieldCheck,
  TrainFront,
} from 'lucide-react';
import {
  computeRoadRoute,
  fetchPaderuNetwork,
  fetchStopEta,
  fetchStops,
} from '../../lib/api.js';
import PassengerMap from './PassengerMap.jsx';
import {
  buildExternalGoogleMapsDirectionsUrl,
  formatDistanceSourceLabel,
  formatGpsBadge,
} from './passengerUtils.js';

export default function StationGuide() {
  const [network, setNetwork] = useState(null);
  const [stops, setStops] = useState([]);
  const [selectedStopId, setSelectedStopId] = useState('');
  const [stopEtas, setStopEtas] = useState([]);
  const [filter, setFilter] = useState('');
  const [userLocation, setUserLocation] = useState(null);
  const [directions, setDirections] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([fetchPaderuNetwork(), fetchStops()])
      .then(([networkRes, stopsRes]) => {
        setNetwork(networkRes.data ?? null);
        const allStops = stopsRes.data ?? [];
        setStops(allStops);
        const paderu = allStops.find((stop) => stop.code === 'PDR-CBS') ?? allStops[0];
        if (paderu) setSelectedStopId(paderu._id);
      })
      .catch((requestError) => setError(`${requestError.message}. Start the backend to load station directory data.`));
  }, []);

  useEffect(() => {
    if (!selectedStopId) return;
    setDirections(null);
    fetchStopEta(selectedStopId)
      .then((res) => setStopEtas(res.data ?? []))
      .catch(() => setStopEtas([]));
  }, [selectedStopId]);

  const selectedStop = useMemo(
    () => stops.find((stop) => String(stop._id) === String(selectedStopId)) ?? null,
    [stops, selectedStopId]
  );

  const filteredCorridors = useMemo(() => {
    const corridors = network?.corridors ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return corridors;
    return corridors.filter((item) =>
      [item.name, item.origin, item.destination, ...(item.via ?? []), ...(item.busTypes ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [network, filter]);

  async function navigateToSelectedStop(originPoint = userLocation) {
    if (!selectedStop?.location) return;
    if (!originPoint) {
      if (!navigator.geolocation) {
        setDirections({
          available: false,
          distanceSource: 'origin-location-needed',
          path: [],
          googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
            destination: selectedStop.location,
            travelMode: 'DRIVE',
          }),
        });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setUserLocation(loc);
          void navigateToSelectedStop(loc);
        },
        () => {
          setDirections({
            available: false,
            distanceSource: 'origin-location-needed',
            path: [],
            googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
              destination: selectedStop.location,
              travelMode: 'DRIVE',
            }),
          });
        },
        { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 }
      );
      return;
    }

    try {
      const res = await computeRoadRoute({
        origin: originPoint,
        destination: selectedStop.location,
        travelMode: 'DRIVE',
        alternatives: false,
      });
      setDirections(res.data ?? null);
    } catch {
      setDirections({
        available: false,
        distanceSource: 'unavailable-google-maps-error',
        path: [],
        googleMapsDirectionsUrl: buildExternalGoogleMapsDirectionsUrl({
          origin: originPoint,
          destination: selectedStop.location,
          travelMode: 'DRIVE',
        }),
      });
    }
  }

  const depot = network?.depot;

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            STATION GUIDE &amp; PADERU NETWORK
          </div>
          <h1>APSRTC Station Guide &amp; Paderu Depot Directory</h1>
          <p>
            Official enquiry numbers, hub facilities, road directions, and publicly verifiable Paderu &amp; ASR agency
            connectivity.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Link
            className="button button-secondary"
            to="/passenger/assistant?prompt=Tell%20me%20about%20Paderu%20depot%20buses%20and%20helplines"
          >
            <Bot size={14} /> Ask AI about Paderu
          </Link>
          <Link className="button button-primary" to="/passenger/routes?from=Paderu%20Bus%20Station">
            Plan from Paderu <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      <div className="demo-banner">
        <div className="demo-banner-icon">
          <ShieldCheck size={16} />
        </div>
        <div>
          <strong>Data transparency notice</strong>
          <span>
            {network?.unverifiedDataNotice ??
              'Official 4-digit OPRS service numbers and live departure timetables are not fabricated. Confirm exact departures on apsrtconline.in.'}
          </span>
        </div>
      </div>

      {error && <div className="inline-alert error">{error}</div>}

      {depot && (
        <section className="panel" style={{ padding: '20px', marginBottom: '18px' }}>
          <div className="passenger-subhead">
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Building2 size={17} /> {depot.name} ({depot.code}) — {depot.district} District
            </strong>
            <span>Official contacts &amp; jurisdiction</span>
          </div>

          <div className="tracking-info-grid" style={{ marginTop: '12px' }}>
            <div>
              <span>Bus Station Address</span>
              <strong>{depot.address}</strong>
            </div>
            <div>
              <span>Paderu Enquiry Desk</span>
              <strong>{depot.enquiryPhones?.join(' / ')}</strong>
            </div>
            <div>
              <span>Depot Manager</span>
              <strong>
                {depot.managerPhone} · {depot.email}
              </strong>
            </div>
            <div>
              <span>APSRTC 24/7 Helpline</span>
              <strong>{depot.helpline?.join(' / ')}</strong>
            </div>
          </div>

          <div style={{ marginTop: '14px' }}>
            <strong style={{ fontSize: '13px', display: 'block', marginBottom: '6px' }}>
              Transport Jurisdiction Mandals (ASR District)
            </strong>
            <p style={{ fontSize: '13px', color: '#475569', margin: 0 }}>
              {depot.jurisdictionMandals?.join(' · ')}
            </p>
          </div>

          <div style={{ marginTop: '14px' }}>
            <strong style={{ fontSize: '13px', display: 'block', marginBottom: '6px' }}>
              Regional Station Enquiry Numbers
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
              {depot.nearbyStationEnquiries?.map((entry) => (
                <div
                  key={entry.station}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '10px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{entry.station}</div>
                  <div style={{ color: '#0f766e', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Phone size={12} /> {entry.phones.join(' / ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="panel" style={{ padding: '20px', marginBottom: '18px' }}>
        <div className="passenger-subhead">
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <TrainFront size={17} /> Station Lookup &amp; Road Directions
          </strong>
          <span>{stops.length} mapped stations &amp; stops</span>
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '12px', alignItems: 'center' }}>
          <label className="journey-field" style={{ minWidth: '280px', flex: 1 }}>
            <span>SELECT STATION / STOP</span>
            <select value={selectedStopId} onChange={(event) => setSelectedStopId(event.target.value)}>
              {stops.map((stop) => (
                <option key={stop._id} value={stop._id}>
                  {stop.name} ({stop.city}) {stop.isHub ? '· Hub' : ''}
                </option>
              ))}
            </select>
          </label>
          {selectedStop && (
            <>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void navigateToSelectedStop()}
              >
                <LocateFixed size={14} /> Navigate to Station
              </button>
              <Link
                className="button button-secondary"
                to={`/passenger/routes?from=${encodeURIComponent(selectedStop.name)}`}
              >
                Search routes from {selectedStop.name} <ArrowRight size={14} />
              </Link>
            </>
          )}
        </div>

        {selectedStop && (
          <div style={{ display: 'grid', gap: '14px', marginTop: '14px' }}>
            <PassengerMap
              stops={stops}
              userLocation={userLocation}
              focusLocation={selectedStop.location}
              guideToStop={selectedStop}
              directionsPolyline={directions?.path?.length >= 2 ? directions.path : null}
              onSelectStop={(stop) => setSelectedStopId(stop._id)}
              height="270px"
            />

            <div className="stop-detail-card">
              <h2>
                {selectedStop.name} ({selectedStop.code})
              </h2>
              <p>
                {selectedStop.city}
                {selectedStop.mandal ? ` · ${selectedStop.mandal} mandal` : ''}
                {selectedStop.district ? ` · ${selectedStop.district} district` : ''}
              </p>
              {selectedStop.enquiryPhone && (
                <span>
                  Enquiry Phone: <strong>{selectedStop.enquiryPhone}</strong>
                </span>
              )}
              <span>
                <strong>Facilities &amp; notes:</strong>{' '}
                {selectedStop.facilities?.length
                  ? selectedStop.facilities.join(' · ')
                  : 'Basic stop point; confirm amenities locally.'}
              </span>
              <span>
                <strong>Linked routes:</strong> {selectedStop.routeCodes?.join(', ') || 'None in current dataset'}
              </span>
              <span>
                <strong>Approaching buses:</strong>
              </span>
              {stopEtas.length ? (
                stopEtas.map((eta) => {
                  const badge = formatGpsBadge(eta);
                  return (
                    <div key={`${eta.busId}-${eta.routeCode}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span>
                        {eta.busNumber} ({eta.routeCode}) ·{' '}
                        {eta.etaMinutes != null ? `~${eta.etaMinutes} min` : 'stopped'} · {badge.text}
                      </span>
                      <Link
                        className="button button-secondary"
                        style={{ fontSize: '11px', padding: '2px 8px' }}
                        to={`/passenger/tracking?busId=${encodeURIComponent(eta.busId)}`}
                      >
                        <Compass size={11} /> Track live
                      </Link>
                    </div>
                  );
                })
              ) : (
                <span>No bus approaching currently.</span>
              )}

              {directions && (
                <div className="passenger-inline-message" style={{ marginTop: '8px' }}>
                  {directions.available ? (
                    <span>
                      Road route: <strong>{directions.distanceKm} km</strong> · ~{directions.durationMins} min (
                      {formatDistanceSourceLabel(directions.distanceSource)}).{' '}
                    </span>
                  ) : (
                    <span>
                      Road route preview unavailable ({directions.distanceSource}).{' '}
                    </span>
                  )}
                  <a
                    href={
                      directions.googleMapsDirectionsUrl ||
                      buildExternalGoogleMapsDirectionsUrl({
                        origin: userLocation,
                        destination: selectedStop.location,
                      })
                    }
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Navigation size={12} /> Open in Google Maps <ExternalLink size={12} />
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="panel" style={{ padding: '20px', marginBottom: '18px' }}>
        <div className="passenger-subhead">
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Route size={17} /> Verified Paderu Bus Corridors
          </strong>
          <span>{filteredCorridors.length} corridors</span>
        </div>

        <label className="journey-field" style={{ marginTop: '12px', maxWidth: '380px' }}>
          <span>FILTER CORRIDORS (PLACE OR SERVICE TYPE)</span>
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="e.g. Narsipatnam, Araku, Sileru, Ultra Deluxe"
          />
        </label>

        <div style={{ display: 'grid', gap: '12px', marginTop: '14px' }}>
          {filteredCorridors.map((corridor) => (
            <article key={corridor.code} className="journey-result-card">
              <div className="journey-card-top">
                <div>
                  <span className="journey-type">
                    {corridor.code} · {corridor.busTypes?.join(' / ')}
                  </span>
                  <h3>{corridor.name}</h3>
                </div>
                <strong className="journey-duration">
                  <Mountain size={14} /> ~{corridor.distanceKm} km · ~{corridor.estimatedDurationMins} min
                </strong>
              </div>
              <div style={{ fontSize: '13px', color: '#334155', display: 'grid', gap: '4px' }}>
                <div>
                  <strong>Via:</strong> {corridor.via?.length ? corridor.via.join(' → ') : 'Direct point-to-point'}
                </div>
                <div>
                  <strong>Indicative fare:</strong>{' '}
                  {corridor.indicativeFareInr?.min != null
                    ? `₹${corridor.indicativeFareInr.min}${
                        corridor.indicativeFareInr.max && corridor.indicativeFareInr.max !== corridor.indicativeFareInr.min
                          ? `–₹${corridor.indicativeFareInr.max}`
                          : ''
                      } (${corridor.indicativeFareInr.basis})`
                    : 'Not published online — check apsrtconline.in or counter'}
                </div>
                <div style={{ color: '#92400e' }}>
                  <strong>Schedule status ({corridor.verificationStatus}):</strong> {corridor.operatingWindowNote}
                </div>
              </div>
              <div className="journey-card-foot">
                <span>Bidirectional corridor</span>
                <Link
                  className="button button-secondary"
                  to={`/passenger/routes?from=${encodeURIComponent(corridor.origin)}&to=${encodeURIComponent(corridor.destination)}`}
                >
                  <MapPin size={14} /> View in Journey Planner
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {network?.connectingHubRecommendations?.length > 0 && (
        <section className="panel" style={{ padding: '20px', marginBottom: '18px' }}>
          <div className="passenger-subhead">
            <strong>Other Districts &amp; Connecting Hub Travel</strong>
            <span>1-transfer / 2-transfer via major hubs</span>
          </div>
          <div style={{ display: 'grid', gap: '10px', marginTop: '12px' }}>
            {network.connectingHubRecommendations.map((item) => (
              <div
                key={item.target}
                style={{ padding: '12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}
              >
                <strong>Paderu ⇄ {item.target}</strong>
                <div style={{ fontSize: '13px', color: '#0f766e', marginTop: '2px' }}>
                  Transfer hubs: {item.transferHubs.join(' or ')}
                </div>
                <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>{item.note}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {network?.unverifiedMandalsNote && (
        <div className="inline-alert warning" style={{ marginBottom: '16px' }}>
          <AlertTriangle size={16} />
          <span>{network.unverifiedMandalsNote}</span>
        </div>
      )}

      <section className="panel" style={{ padding: '16px' }}>
        <strong style={{ fontSize: '13px', display: 'block', marginBottom: '8px' }}>Official APSRTC &amp; District Sources</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          {(network?.sources ?? []).map((source) => (
            <a
              key={source.label}
              href={source.url}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              {source.label} <ExternalLink size={12} />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}

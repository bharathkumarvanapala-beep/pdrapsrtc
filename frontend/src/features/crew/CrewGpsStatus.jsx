import { useCallback, useEffect, useMemo, useState } from 'react';
import { LocateFixed, Radio, RefreshCw, Send } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import { fetchFleet, fetchSimulationStatus, fetchStops, pushCrewGps } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';
import {
  CrewAuthGate,
  CrewIdentityStrip,
  CrewSafetyNotice,
  CrewStatusPill,
  formatDateTime,
  useCrewAuth,
  useCrewContext,
} from './crewShared.jsx';

export default function CrewGpsStatus() {
  const auth = useCrewAuth();
  const { context, loading, error, setError, refresh } = useCrewContext(auth.token);

  const [simStatus, setSimStatus] = useState(null);
  const [stops, setStops] = useState([]);
  const [fleetBus, setFleetBus] = useState(null);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [speedKph, setSpeedKph] = useState('32');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');

  const bus = fleetBus || context?.bus;
  const route = context?.route;
  const crew = context?.crew;
  const depot = context?.depot;

  const loadFeed = useCallback(async () => {
    try {
      const [simRes, stopsRes, fleetRes] = await Promise.allSettled([
        fetchSimulationStatus(),
        fetchStops(route?.code ? { q: '' } : {}),
        fetchFleet(),
      ]);
      if (simRes.status === 'fulfilled') setSimStatus(simRes.value?.data ?? null);
      if (stopsRes.status === 'fulfilled') setStops(stopsRes.value?.data ?? []);
      if (fleetRes.status === 'fulfilled' && context?.bus?._id) {
        const match = (fleetRes.value?.data ?? []).find((item) => item._id === context.bus._id);
        if (match) setFleetBus(match);
      }
    } catch {
      // Non-fatal public feed error handled by status display
    }
  }, [context?.bus?._id, route?.code]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    if (bus?.location?.lat && !lat) {
      setLat(String(bus.location.lat));
      setLng(String(bus.location.lng));
      setSpeedKph(String(bus.speedKph ?? 0));
    }
  }, [bus?.location?.lat, bus?.location?.lng, bus?.speedKph, lat]);

  useEffect(() => {
    const socket = getDemoSocket(auth.token ? 'crew' : undefined);
    const onPositions = (message) => {
      if (!context?.bus?._id) return;
      const match = (message?.positions ?? []).find((item) => String(item.busId) === String(context.bus._id));
      if (match) {
        setFleetBus((prev) => ({
          ...(prev || context.bus),
          location: match.location,
          speedKph: match.speedKph,
          status: match.status,
          gpsSource: match.gpsSource,
        }));
      }
    };
    socket.on('fleet:positions', onPositions);
    if (!socket.connected) socket.connect();
    return () => {
      socket.off('fleet:positions', onPositions);
    };
  }, [auth.token, context?.bus]);

  const routeStops = useMemo(() => {
    if (!route?.code) return stops.slice(0, 12);
    const matching = stops.filter((stop) => stop.routeCodes?.includes(route.code));
    return matching.length ? matching : stops.slice(0, 12);
  }, [route?.code, stops]);

  function handleUseBrowserLocation() {
    if (!navigator.geolocation) {
      setError('Browser geolocation is unavailable on this device.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLat(position.coords.latitude.toFixed(6));
        setLng(position.coords.longitude.toFixed(6));
        if (Number.isFinite(position.coords.speed) && position.coords.speed >= 0) {
          setSpeedKph(String(Math.round(position.coords.speed * 3.6)));
        }
        setNotice('Captured device browser coordinates (not yet transmitted).');
      },
      (geoError) => {
        setError(geoError.message || 'Location permission denied.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function handlePushGps(event) {
    event.preventDefault();
    if (!auth.token) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const response = await pushCrewGps(
        {
          lat: Number(lat),
          lng: Number(lng),
          speedKph: Number(speedKph) || 0,
        },
        auth.token,
      );
      setFleetBus(response?.data ?? null);
      setNotice('Crew GPS ping transmitted (`gpsSource: crew-gps`).');
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  const activeGpsSource = bus?.location?.source || bus?.gpsSource || context?.gpsSource || 'simulated';

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            CREW PORTAL · TELEMETRY & GPS FEED
          </div>
          <h1>Crew GPS Status & Live Ping</h1>
          <p>Inspect the server simulation feed, verify your assigned vehicle coordinates, or transmit a crew device GPS ping.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button button-secondary" onClick={() => void loadFeed()} disabled={loading}>
            <RefreshCw size={14} /> Refresh Telemetry
          </button>
        </div>
      </div>

      <CrewAuthGate auth={auth} onSignedIn={() => void refresh()} title="Sign in as Crew to transmit device GPS pings" />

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
        <CrewIdentityStrip
          auth={auth}
          crew={crew}
          depot={depot}
          onRefresh={() => {
            void refresh();
            void loadFeed();
          }}
          refreshing={loading}
        />
      )}

      <div className="panel" style={{ marginTop: 14 }}>
        <div className="gps-state" style={{ margin: 0 }}>
          <span className={`gps-icon ${simStatus?.enabled ? 'active' : ''}`}>
            <Radio size={18} />
          </span>
          <div>
            <strong>
              {simStatus?.enabled
                ? 'Server GPS simulation is running'
                : simStatus
                  ? 'Server GPS simulation is paused'
                  : 'Checking GPS simulation feed…'}
            </strong>
            <span>
              Active vehicle feed: {activeGpsSource} · Simulator interval: {simStatus?.intervalMs ?? '—'} ms · Start/stop is managed by Administration Control Centre
            </span>
          </div>
          <CrewStatusPill
            status={activeGpsSource === 'crew-gps' ? 'on_duty' : 'monitoring'}
            label={activeGpsSource === 'crew-gps' ? 'CREW-GPS' : 'SIMULATED'}
          />
        </div>
      </div>

      <div className="dashboard-grid" style={{ marginTop: 14 }}>
        <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div className="panel-heading">
            <div>
              <h2>Vehicle Telemetry & Map</h2>
              <p>{bus ? `${bus.busNumber} · ${route?.name || bus.routeId}` : 'Sign in to inspect your assigned bus position.'}</p>
            </div>
            {bus?.status && <CrewStatusPill status={bus.status} />}
          </div>

          <MapShell
            stops={routeStops}
            buses={bus ? [bus] : []}
            selectedRoute={route}
            focusLocation={bus?.location?.lat ? bus.location : null}
            height="280px"
            tag={activeGpsSource === 'crew-gps' ? 'CREW DEVICE GPS PING (DEMO)' : 'SIMULATED GPS FEED'}
            showLegend
          />

          <div className="tracking-info-grid" style={{ margin: 0 }}>
            <div>
              <span>Coordinates</span>
              <strong>
                {Number.isFinite(bus?.location?.lat)
                  ? `${bus.location.lat.toFixed(4)}, ${bus.location.lng.toFixed(4)}`
                  : '—'}
              </strong>
            </div>
            <div>
              <span>Speed</span>
              <strong>{bus?.speedKph ?? 0} km/h</strong>
            </div>
            <div>
              <span>GPS Source</span>
              <strong>{activeGpsSource}</strong>
            </div>
            <div>
              <span>Last Updated</span>
              <strong>{formatDateTime(bus?.location?.updatedAt)}</strong>
            </div>
          </div>
        </div>

        <div className="panel" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div className="panel-heading">
            <div>
              <h2>Send Crew Device GPS Ping</h2>
              <p>Override simulated coordinates with a live crew location ping (`POST /api/crew/gps`).</p>
            </div>
            <LocateFixed size={18} style={{ color: '#0d9584' }} />
          </div>

          {auth.token ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="button button-secondary" onClick={handleUseBrowserLocation}>
                  <LocateFixed size={14} /> Use Browser Location
                </button>
                {routeStops.slice(0, 3).map((stop) => (
                  <button
                    key={stop._id || stop.code}
                    type="button"
                    className="select-chip-btn"
                    onClick={() => {
                      setLat(String(stop.location.lat));
                      setLng(String(stop.location.lng));
                      setNotice(`Coordinates set to ${stop.name}.`);
                    }}
                  >
                    Snap: {stop.name}
                  </button>
                ))}
              </div>

              <form className="module-form" style={{ margin: 0 }} onSubmit={handlePushGps}>
                <label className="form-field">
                  Latitude
                  <input
                    type="number"
                    step="0.000001"
                    min="-90"
                    max="90"
                    required
                    value={lat}
                    onChange={(event) => setLat(event.target.value)}
                    placeholder="e.g. 18.0800"
                  />
                </label>
                <label className="form-field">
                  Longitude
                  <input
                    type="number"
                    step="0.000001"
                    min="-180"
                    max="180"
                    required
                    value={lng}
                    onChange={(event) => setLng(event.target.value)}
                    placeholder="e.g. 82.6600"
                  />
                </label>
                <label className="form-field form-field-wide">
                  Reported Speed (km/h)
                  <input
                    type="number"
                    min="0"
                    max="140"
                    value={speedKph}
                    onChange={(event) => setSpeedKph(event.target.value)}
                  />
                </label>
                <button type="submit" className="button button-primary form-submit" disabled={sending || !bus}>
                  <Send size={14} /> {sending ? 'Transmitting…' : 'Transmit Crew GPS Ping'}
                </button>
              </form>
            </>
          ) : (
            <div className="empty-state">
              <LocateFixed size={20} />
              <strong>Crew sign-in required</strong>
              <span>Sign in above to send live GPS updates for your assigned bus.</span>
            </div>
          )}
        </div>
      </div>

      <CrewSafetyNotice gpsSource={activeGpsSource} />
    </div>
  );
}

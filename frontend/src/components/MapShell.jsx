import { Component, Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { LocateFixed, Radio } from 'lucide-react';
import { decodeEncodedPolyline, isGoogleMapsConfigured } from '../lib/googleMaps.js';
import 'leaflet/dist/leaflet.css';

const GoogleMapCanvas = lazy(() => import('./GoogleMapCanvas.jsx'));

const DEFAULT_CENTER = [17.45, 82.65];

function haversineKm(a, b) {
  if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function describeGpsSource(source) {
  if (source === 'authorized-gps' || source === 'obu-telemetry' || source === 'authorized-system') return 'Authorized GPS';
  if (source === 'crew-gps' || source === 'crew-live') return 'Crew GPS';
  if (source === 'none') return 'GPS Unavailable';
  return 'Simulated GPS';
}

export function describeFreshness(status) {
  if (status === 'live') return 'LIVE';
  if (status === 'aging') return 'AGING';
  if (status === 'stale') return 'STALE';
  if (status === 'unavailable') return 'UNAVAILABLE';
  return 'SIMULATED';
}

function normalizePositions(input = []) {
  if (!input) return [];
  if (typeof input === 'string') {
    return decodeEncodedPolyline(input).map((pt) => [pt.lat, pt.lng]);
  }
  if (!Array.isArray(input) && typeof input.encodedPolyline === 'string' && input.encodedPolyline.length) {
    return decodeEncodedPolyline(input.encodedPolyline).map((pt) => [pt.lat, pt.lng]);
  }
  const points = Array.isArray(input) ? input : input.positions ?? input.path ?? [];
  return points
    .map((pt) => (Array.isArray(pt) ? pt : [pt?.lat, pt?.lng]))
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
}

function MapViewportController({ center, zoom, bounds }) {
  const map = useMap();
  const centerLat = center?.[0];
  const centerLng = center?.[1];
  const boundsKey = bounds ? JSON.stringify(bounds) : '';

  useEffect(() => {
    if (bounds && bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
      return;
    }
    if (Number.isFinite(centerLat) && Number.isFinite(centerLng)) {
      map.setView([centerLat, centerLng], zoom, { animate: true });
    }
  }, [map, centerLat, centerLng, zoom, boundsKey]);

  return null;
}

function MapClickListener({ onMapClick }) {
  useMapEvents({
    click(event) {
      if (onMapClick) onMapClick({ lat: Number(event.latlng.lat.toFixed(6)), lng: Number(event.latlng.lng.toFixed(6)) });
    },
  });
  return null;
}

function LeafletMapCanvas({
  stops = [],
  buses = [],
  polylines = [],
  selectedRoute = null,
  directionsPolyline = null,
  routeAlternatives = [],
  userLocation = null,
  guideToStop = null,
  focusLocation = null,
  center: explicitCenter,
  zoom: explicitZoom,
  scrollWheelZoom = true,
  zoomControl = true,
  height = '380px',
  className = '',
  tag = 'auto',
  showLegend = false,
  fallbackReason = '',
  onSelectStop,
  onSelectBus,
  onDirectionsRequest,
  onMapClick,
  children,
}) {
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  const visibleStops = useMemo(
    () => stops.filter((stop) => Number.isFinite(stop.location?.lat) && Number.isFinite(stop.location?.lng)),
    [stops],
  );
  const visibleBuses = useMemo(
    () => buses.filter((bus) => Number.isFinite(bus.location?.lat) && Number.isFinite(bus.location?.lng)),
    [buses],
  );

  const allPolylines = useMemo(() => {
    const list = [];

    routeAlternatives.forEach((alt, index) => {
      const positions = normalizePositions(alt);
      if (positions.length > 1) {
        list.push({
          id: alt.id ?? `alt-${index}`,
          positions,
          color: alt.selected ? '#0d9584' : '#8da2ad',
          weight: alt.selected ? 5 : 4,
          opacity: alt.selected ? 0.9 : 0.6,
          dashArray: alt.selected ? undefined : '6 6',
          label: alt.label ?? `Alternative ${index + 1}`,
        });
      }
    });

    polylines.forEach((line, index) => {
      const positions = normalizePositions(line);
      if (positions.length > 1) {
        list.push({
          id: line.id ?? `line-${index}`,
          positions,
          color: line.color ?? (index === 0 ? '#0d9584' : '#3478d4'),
          weight: line.weight ?? 5,
          opacity: line.opacity ?? 0.85,
          dashArray: line.dashArray,
          label: line.label,
        });
      }
    });

    if (selectedRoute) {
      const positions = normalizePositions(selectedRoute);
      if (positions.length > 1) {
        list.push({
          id: `route-${selectedRoute.code ?? 'selected'}`,
          positions,
          color: '#0d9584',
          weight: 5,
          opacity: 0.85,
          dashArray: selectedRoute.distanceSource === 'google-routes' || selectedRoute.source === 'demo-calculation' ? undefined : '8 7',
          label: selectedRoute.name ?? selectedRoute.code,
        });
      }
    }

    if (directionsPolyline) {
      const positions = normalizePositions(directionsPolyline);
      if (positions.length > 1) {
        list.push({
          id: 'directions-polyline',
          positions,
          color: directionsPolyline.color ?? '#2563eb',
          weight: directionsPolyline.weight ?? 5,
          opacity: directionsPolyline.opacity ?? 0.9,
          dashArray: directionsPolyline.dashArray,
          label: directionsPolyline.label ?? 'Road directions to station',
        });
      }
    }

    if (userLocation && guideToStop?.location && Number.isFinite(guideToStop.location.lat) && Number.isFinite(guideToStop.location.lng) && !directionsPolyline) {
      list.push({
        id: 'guidance-line',
        positions: [[userLocation.lat, userLocation.lng], [guideToStop.location.lat, guideToStop.location.lng]],
        color: '#3478d4',
        weight: 3,
        opacity: 0.85,
        dashArray: '5 7',
        label: `Straight-line reference to ${guideToStop.name}`,
      });
    }
    return list;
  }, [polylines, selectedRoute, directionsPolyline, routeAlternatives, userLocation, guideToStop]);

  const computedCenter = useMemo(() => {
    if (explicitCenter && Number.isFinite(explicitCenter[0]) && Number.isFinite(explicitCenter[1])) return explicitCenter;
    if (focusLocation && Number.isFinite(focusLocation.lat) && Number.isFinite(focusLocation.lng)) return [focusLocation.lat, focusLocation.lng];
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) return [userLocation.lat, userLocation.lng];
    if (visibleStops.length) return [visibleStops[0].location.lat, visibleStops[0].location.lng];
    if (visibleBuses.length) return [visibleBuses[0].location.lat, visibleBuses[0].location.lng];
    return DEFAULT_CENTER;
  }, [explicitCenter, focusLocation, userLocation, visibleStops, visibleBuses]);

  const computedZoom = explicitZoom ?? (focusLocation || userLocation ? 11 : 7);

  const fitBounds = useMemo(() => {
    if (explicitCenter || focusLocation) return null;
    const linePoints = allPolylines.flatMap((line) => line.positions);
    if (linePoints.length >= 2) return linePoints;
    return null;
  }, [explicitCenter, focusLocation, allPolylines]);

  const resolvedTag = useMemo(() => {
    if (!tag) return null;
    if (tag !== 'auto') return tag;
    const hasOfficial = visibleBuses.some((bus) => ['authorized-gps', 'obu-telemetry', 'authorized-system'].includes(bus.gpsSource ?? bus.location?.source));
    const hasCrew = visibleBuses.some((bus) => ['crew-gps', 'crew-live'].includes(bus.gpsSource ?? bus.location?.source));
    if (hasOfficial) return 'OFFICIAL + DEMO FLEET MAP · LEAFLET FALLBACK';
    if (hasCrew) return 'CREW + SIMULATED GPS · LEAFLET FALLBACK';
    return 'DEMONSTRATION LOCATIONS · SIMULATED GPS (OSM)';
  }, [tag, visibleBuses]);

  const handleStopSelect = (stop) => {
    if (!onSelectStop) return;
    const dist = userLocation ? haversineKm(userLocation, stop.location) : stop.distanceKm;
    onSelectStop({ ...stop, ...(Number.isFinite(dist) ? { distanceKm: dist } : {}) });
  };

  return (
    <div className={`passenger-map ${className}`.trim()} style={{ height }}>
      <MapContainer center={computedCenter} zoom={computedZoom} scrollWheelZoom={scrollWheelZoom} zoomControl={zoomControl}>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          eventHandlers={{
            tileerror: () => setTilesUnavailable(true),
            tileload: () => setTilesUnavailable(false),
          }}
        />
        <MapViewportController center={computedCenter} zoom={computedZoom} bounds={fitBounds} />
        {onMapClick && <MapClickListener onMapClick={onMapClick} />}

        {allPolylines.map((line) => (
          <Polyline
            key={line.id}
            positions={line.positions}
            pathOptions={{ color: line.color, weight: line.weight, opacity: line.opacity, dashArray: line.dashArray }}
          >
            {line.label && <Tooltip sticky>{line.label}</Tooltip>}
          </Polyline>
        ))}

        {visibleStops.map((stop) => (
          <CircleMarker
            key={stop._id ?? stop.code ?? stop.name}
            center={[stop.location.lat, stop.location.lng]}
            radius={stop.isHub ? 7 : 6}
            pathOptions={{ color: '#fff', weight: 2, fillColor: stop.isHub ? '#0d9584' : '#e7a13b', fillOpacity: 0.96 }}
            eventHandlers={{ click: () => handleStopSelect(stop) }}
          >
            <Tooltip>{stop.name} · {stop.city ?? 'Stop'}</Tooltip>
            <Popup>
              <div className="map-popup">
                <strong>{stop.name}</strong>
                <span>{stop.city}{stop.mandal ? ` · ${stop.mandal}` : ''}</span>
                <span>{stop.routeCodes?.join(', ') || 'No route linked'}</span>
                {userLocation && <span>Straight-line ~{haversineKm(userLocation, stop.location)?.toFixed(1)} km</span>}
                {stop.nextBuses?.slice(0, 2).map((bus) => {
                  const busSrc = describeGpsSource(bus.gpsSource);
                  return (
                    <span key={bus.busId}>
                      {bus.busNumber} · ~{bus.etaMinutes ?? '—'} min · {busSrc}
                    </span>
                  );
                })}
                {onSelectStop && <button type="button" onClick={() => handleStopSelect(stop)}>View stop details</button>}
                {onDirectionsRequest && <button type="button" onClick={() => onDirectionsRequest(stop)}>Navigate to station</button>}
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {visibleBuses.map((bus) => {
          const src = bus.gpsSource ?? bus.location?.source ?? 'simulated';
          const freshness = bus.trackingStatus ?? (src === 'simulated' ? 'simulated' : 'live');
          const srcLabel = describeGpsSource(src);
          const freshLabel = describeFreshness(freshness);
          const markerColor = freshness === 'stale' || freshness === 'unavailable'
            ? '#91a0a5'
            : bus.status === 'delayed' || freshness === 'aging'
              ? '#e6a03a'
              : '#0d9a72';

          return (
            <CircleMarker
              key={bus._id ?? bus.busId ?? bus.busNumber}
              center={[bus.location.lat, bus.location.lng]}
              radius={8}
              pathOptions={{ color: '#fff', weight: 2, fillColor: markerColor, fillOpacity: 1 }}
              eventHandlers={{ click: () => onSelectBus?.(bus) }}
            >
              <Tooltip>{bus.busNumber} · {bus.routeName ?? bus.routeId} · {freshLabel} · {srcLabel}</Tooltip>
              <Popup>
                <div className="map-popup">
                  <strong>{bus.busNumber}{bus.registrationNumber ? ` (${bus.registrationNumber})` : ''}</strong>
                  <span>{bus.routeName ?? bus.routeId}</span>
                  <span>Status: {bus.status} · {freshLabel}</span>
                  <span>Source: {srcLabel}</span>
                  <span>Speed: {bus.speedKph ?? 0} km/h</span>
                  <span>ETA: {bus.etaMinutes !== null && bus.etaMinutes !== undefined ? `~${bus.etaMinutes} min` : '—'}</span>
                  {onSelectBus && <button type="button" onClick={() => onSelectBus(bus)}>View bus details</button>}
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng) && (
          <CircleMarker center={[userLocation.lat, userLocation.lng]} radius={9} pathOptions={{ color: '#fff', weight: 3, fillColor: '#3478d4', fillOpacity: 1 }}>
            <Tooltip>Your browser location (local only)</Tooltip>
            <Popup>Your selected location · stays in browser memory.</Popup>
          </CircleMarker>
        )}

        {children}
      </MapContainer>

      {resolvedTag && (
        <span className="passenger-map-tag">
          <Radio size={13} /> {resolvedTag}
        </span>
      )}
      <span className="passenger-map-credit">
        {fallbackReason ? `OSM fallback (${fallbackReason}) · ` : ''}Map tiles © OpenStreetMap contributors
      </span>
      {showLegend && (
        <div className="map-legend">
          <span><i className="legend-green-dot" /> Live / Active</span>
          <span><i className="legend-amber-dot" /> Delayed / Aging</span>
        </div>
      )}
      {tilesUnavailable && (
        <div className="map-offline-message">
          <LocateFixed size={15} /> Map tiles need internet access; stop and route data remains available.
        </div>
      )}
    </div>
  );
}

class MapErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return this.props.fallback?.(this.state.error?.message || 'Google Maps failed to render') ?? null;
    }
    return this.props.children;
  }
}

export default function MapShell(props) {
  const [fallbackReason, setFallbackReason] = useState('');
  const useGoogle = !props.preferLeaflet && isGoogleMapsConfigured() && !fallbackReason;

  if (useGoogle) {
    return (
      <MapErrorBoundary fallback={(reason) => <LeafletMapCanvas {...props} fallbackReason={reason} />}>
        <Suspense fallback={<LeafletMapCanvas {...props} />}>
          <GoogleMapCanvas
            {...props}
            onFallback={(reason) => setFallbackReason(reason || 'Google Maps unavailable')}
          />
        </Suspense>
      </MapErrorBoundary>
    );
  }

  return <LeafletMapCanvas {...props} fallbackReason={fallbackReason} />;
}

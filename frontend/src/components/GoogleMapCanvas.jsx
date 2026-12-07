import { useEffect, useMemo, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  decodeEncodedPolyline,
  getGoogleMapsMapId,
  loadGoogleMapsApi,
} from '../lib/googleMaps.js';

const DEFAULT_CENTER = { lat: 17.45, lng: 82.65 };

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

function describeSource(source) {
  if (source === 'authorized-gps' || source === 'obu-telemetry' || source === 'authorized-system') return 'Authorized GPS';
  if (source === 'crew-gps' || source === 'crew-live') return 'Crew GPS';
  if (source === 'none') return 'GPS Unavailable';
  return 'Simulated GPS';
}

function describeFreshnessLabel(status) {
  if (status === 'live') return 'LIVE';
  if (status === 'aging') return 'AGING';
  if (status === 'stale') return 'STALE';
  if (status === 'unavailable') return 'UNAVAILABLE';
  return 'SIMULATED';
}

function formatGpsAge(lastGpsAt) {
  if (!lastGpsAt) return null;
  const ts = new Date(lastGpsAt).getTime();
  if (!Number.isFinite(ts)) return null;
  const secs = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

function normalizePathPoints(line) {
  if (!line) return [];
  if (typeof line.encodedPolyline === 'string' && line.encodedPolyline.length) {
    return decodeEncodedPolyline(line.encodedPolyline);
  }
  const raw = Array.isArray(line) ? line : line.positions ?? line.path ?? [];
  return raw
    .map((pt) => (Array.isArray(pt) ? { lat: Number(pt[0]), lng: Number(pt[1]) } : { lat: Number(pt?.lat), lng: Number(pt?.lng) }))
    .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
}

function createPopupElement({ title, lines = [], actions = [] }) {
  const root = document.createElement('div');
  root.className = 'map-popup';
  root.style.minWidth = '190px';

  const strong = document.createElement('strong');
  strong.textContent = title;
  root.appendChild(strong);

  for (const line of lines) {
    if (!line) continue;
    const span = document.createElement('span');
    span.textContent = line;
    root.appendChild(span);
  }

  for (const action of actions) {
    if (action.href) {
      const link = document.createElement('a');
      link.href = action.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = action.label;
      link.style.marginTop = '4px';
      link.style.fontWeight = '700';
      link.style.color = '#0d9584';
      link.style.textDecoration = 'underline';
      root.appendChild(link);
    } else if (action.onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', action.onClick);
      root.appendChild(btn);
    }
  }
  return root;
}

export default function GoogleMapCanvas({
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
  onSelectStop,
  onSelectBus,
  onDirectionsRequest,
  onMapClick,
  onFallback,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const infoWindowRef = useRef(null);
  const overlaysRef = useRef([]);
  const [mapsApi, setMapsApi] = useState(null);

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
      const path = normalizePathPoints(alt);
      if (path.length > 1) {
        list.push({
          id: alt.id ?? `alt-${index}`,
          path,
          color: alt.selected ? '#0d9584' : '#8da2ad',
          weight: alt.selected ? 5 : 4,
          opacity: alt.selected ? 0.9 : 0.65,
          dashed: !alt.selected,
          label: alt.label ?? alt.summary ?? `Alternative ${index + 1}`,
        });
      }
    });

    polylines.forEach((line, index) => {
      const path = normalizePathPoints(line);
      if (path.length > 1) {
        list.push({
          id: line.id ?? `line-${index}`,
          path,
          color: line.color ?? (index === 0 ? '#0d9584' : '#3478d4'),
          weight: line.weight ?? 5,
          opacity: line.opacity ?? 0.85,
          dashed: Boolean(line.dashArray),
          label: line.label,
        });
      }
    });

    if (selectedRoute) {
      const path = normalizePathPoints(selectedRoute);
      if (path.length > 1) {
        list.push({
          id: `route-${selectedRoute.code ?? 'selected'}`,
          path,
          color: '#0d9584',
          weight: 5,
          opacity: 0.88,
          dashed: !(selectedRoute.distanceSource === 'google-routes' || selectedRoute.source === 'demo-calculation'),
          label: selectedRoute.name ?? selectedRoute.code,
        });
      }
    }

    if (directionsPolyline) {
      const path = normalizePathPoints(directionsPolyline);
      if (path.length > 1) {
        list.push({
          id: 'directions-polyline',
          path,
          color: directionsPolyline.color ?? '#2563eb',
          weight: directionsPolyline.weight ?? 5,
          opacity: directionsPolyline.opacity ?? 0.92,
          dashed: Boolean(directionsPolyline.dashArray),
          label: directionsPolyline.label ?? 'Road directions to station',
        });
      }
    }

    if (userLocation && guideToStop?.location && Number.isFinite(guideToStop.location.lat) && Number.isFinite(guideToStop.location.lng) && !directionsPolyline) {
      list.push({
        id: 'guidance-line',
        path: [
          { lat: userLocation.lat, lng: userLocation.lng },
          { lat: guideToStop.location.lat, lng: guideToStop.location.lng },
        ],
        color: '#3478d4',
        weight: 3,
        opacity: 0.85,
        dashed: true,
        label: `Straight-line reference to ${guideToStop.name}`,
      });
    }
    return list;
  }, [polylines, selectedRoute, directionsPolyline, routeAlternatives, userLocation, guideToStop]);

  const computedCenter = useMemo(() => {
    if (explicitCenter && Number.isFinite(explicitCenter[0]) && Number.isFinite(explicitCenter[1])) {
      return { lat: explicitCenter[0], lng: explicitCenter[1] };
    }
    if (focusLocation && Number.isFinite(focusLocation.lat) && Number.isFinite(focusLocation.lng)) {
      return { lat: focusLocation.lat, lng: focusLocation.lng };
    }
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      return { lat: userLocation.lat, lng: userLocation.lng };
    }
    if (visibleStops.length) return { lat: visibleStops[0].location.lat, lng: visibleStops[0].location.lng };
    if (visibleBuses.length) return { lat: visibleBuses[0].location.lat, lng: visibleBuses[0].location.lng };
    return DEFAULT_CENTER;
  }, [explicitCenter, focusLocation, userLocation, visibleStops, visibleBuses]);

  const computedZoom = explicitZoom ?? (focusLocation || userLocation ? 11 : 8);

  const resolvedTag = useMemo(() => {
    if (!tag) return null;
    if (tag !== 'auto') return tag;
    const hasOfficial = visibleBuses.some((bus) => ['authorized-gps', 'obu-telemetry', 'authorized-system'].includes(bus.gpsSource ?? bus.location?.source));
    const hasCrew = visibleBuses.some((bus) => ['crew-gps', 'crew-live'].includes(bus.gpsSource ?? bus.location?.source));
    if (hasOfficial) return 'GOOGLE MAPS · OFFICIAL + DEMO FLEET';
    if (hasCrew) return 'GOOGLE MAPS · CREW + SIMULATED GPS';
    return 'GOOGLE MAPS · DEMONSTRATION LOCATIONS · SIMULATED GPS';
  }, [tag, visibleBuses]);

  useEffect(() => {
    let active = true;
    loadGoogleMapsApi()
      .then((maps) => {
        if (active) setMapsApi(maps);
      })
      .catch((error) => {
        if (active) onFallback?.(error?.message || 'Google Maps unavailable');
      });
    return () => {
      active = false;
    };
  }, [onFallback]);

  useEffect(() => {
    if (!mapsApi || !containerRef.current || mapRef.current) return undefined;
    const mapId = getGoogleMapsMapId();
    const map = new mapsApi.Map(containerRef.current, {
      center: computedCenter,
      zoom: computedZoom,
      scrollwheel: scrollWheelZoom,
      zoomControl,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      ...(mapId ? { mapId } : {}),
    });
    mapRef.current = map;
    infoWindowRef.current = new mapsApi.InfoWindow();

    return () => {
      overlaysRef.current.forEach((item) => item.setMap?.(null));
      overlaysRef.current = [];
      infoWindowRef.current?.close();
      mapRef.current = null;
    };
  }, [mapsApi]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapsApi || !map) return undefined;
    map.setOptions({ scrollwheel: scrollWheelZoom, zoomControl });
    if (!onMapClick) return undefined;
    const listener = map.addListener('click', (event) => {
      if (!event?.latLng) return;
      onMapClick({
        lat: Number(event.latLng.lat().toFixed(6)),
        lng: Number(event.latLng.lng().toFixed(6)),
      });
    });
    return () => listener.remove();
  }, [mapsApi, onMapClick, scrollWheelZoom, zoomControl]);

  useEffect(() => {
    const map = mapRef.current;
    const infoWindow = infoWindowRef.current;
    if (!mapsApi || !map) return;

    overlaysRef.current.forEach((overlay) => overlay.setMap?.(null));
    overlaysRef.current = [];

    for (const line of allPolylines) {
      const polylineOptions = {
        path: line.path,
        map,
        strokeColor: line.color,
        strokeWeight: line.weight,
        strokeOpacity: line.dashed ? 0 : line.opacity,
      };
      if (line.dashed) {
        polylineOptions.icons = [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: line.opacity,
              strokeColor: line.color,
              scale: Math.max(2, Math.round(line.weight * 0.7)),
            },
            offset: '0',
            repeat: '14px',
          },
        ];
      }
      const polyline = new mapsApi.Polyline(polylineOptions);
      if (line.label && infoWindow) {
        polyline.addListener('click', (event) => {
          infoWindow.setContent(createPopupElement({ title: line.label }));
          infoWindow.setPosition(event.latLng);
          infoWindow.open(map);
        });
      }
      overlaysRef.current.push(polyline);
    }

    for (const stop of visibleStops) {
      const position = { lat: stop.location.lat, lng: stop.location.lng };
      const marker = new mapsApi.Marker({
        position,
        map,
        title: `${stop.name} · ${stop.city ?? 'Stop'}`,
        icon: {
          path: mapsApi.SymbolPath.CIRCLE,
          scale: stop.isHub ? 8 : 6.5,
          fillColor: stop.isHub ? '#0d9584' : '#e7a13b',
          fillOpacity: 0.98,
          strokeColor: '#ffffff',
          strokeWeight: 2,
        },
      });

      marker.addListener('click', () => {
        const dist = userLocation ? haversineKm(userLocation, stop.location) : stop.distanceKm;
        const enrichedStop = { ...stop, ...(Number.isFinite(dist) ? { distanceKm: dist } : {}) };
        const lines = [
          [stop.city, stop.mandal].filter(Boolean).join(' · '),
          stop.routeCodes?.length ? `Routes: ${stop.routeCodes.join(', ')}` : 'No route linked',
          userLocation && Number.isFinite(dist) ? `Straight-line reference ~${dist.toFixed(1)} km` : null,
          ...(stop.nextBuses ?? []).slice(0, 2).map((bus) => `${bus.busNumber} · ~${bus.etaMinutes ?? '—'} min · ${describeSource(bus.gpsSource)}`),
        ];
        const actions = [
          {
            label: 'Open directions in Google Maps',
            href: buildGoogleMapsDirectionsUrl({ origin: userLocation, destination: stop.location, travelMode: 'DRIVE' }),
          },
        ];
        if (onSelectStop) actions.push({ label: 'View stop details', onClick: () => onSelectStop(enrichedStop) });
        if (onDirectionsRequest) actions.push({ label: 'Navigate to station', onClick: () => onDirectionsRequest(enrichedStop) });

        if (infoWindow) {
          infoWindow.setContent(createPopupElement({ title: stop.name, lines, actions }));
          infoWindow.open(map, marker);
        }
        onSelectStop?.(enrichedStop);
      });
      overlaysRef.current.push(marker);
    }

    for (const bus of visibleBuses) {
      const src = bus.gpsSource ?? bus.location?.source ?? 'simulated';
      const freshness = bus.trackingStatus ?? (src === 'simulated' ? 'simulated' : 'live');
      const srcLabel = describeSource(src);
      const freshLabel = describeFreshnessLabel(freshness);
      const ageLabel = formatGpsAge(bus.lastGpsAt);
      const fillColor = freshness === 'stale' || freshness === 'unavailable'
        ? '#91a0a5'
        : bus.status === 'delayed' || freshness === 'aging'
          ? '#e6a03a'
          : '#0d9a72';

      const marker = new mapsApi.Marker({
        position: { lat: bus.location.lat, lng: bus.location.lng },
        map,
        title: `${bus.busNumber} · ${bus.routeName ?? bus.routeId} · ${freshLabel} · ${srcLabel}`,
        icon: {
          path: mapsApi.SymbolPath.CIRCLE,
          scale: 9,
          fillColor,
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2.5,
        },
        zIndex: 10,
      });

      marker.addListener('click', () => {
        const title = `${bus.busNumber}${bus.registrationNumber ? ` (${bus.registrationNumber})` : ''}`;
        const lines = [
          bus.serviceNumber ? `Service: ${bus.serviceNumber} · ${bus.routeName ?? bus.routeId}` : (bus.routeName ?? bus.routeId),
          `Status: ${bus.status} · Freshness: ${freshLabel}${ageLabel ? ` (${ageLabel})` : ''}`,
          `Source: ${srcLabel}`,
          `Coords: ${bus.location.lat.toFixed(4)}, ${bus.location.lng.toFixed(4)}`,
          `Speed: ${bus.speedKph ?? 0} km/h · Next: ${bus.nextStop ?? '—'}`,
          `ETA: ${bus.etaMinutes !== null && bus.etaMinutes !== undefined ? `~${bus.etaMinutes} min` : '—'}`,
        ];
        const actions = [];
        if (onSelectBus) actions.push({ label: 'View bus details', onClick: () => onSelectBus(bus) });
        if (infoWindow) {
          infoWindow.setContent(createPopupElement({ title, lines, actions }));
          infoWindow.open(map, marker);
        }
        onSelectBus?.(bus);
      });
      overlaysRef.current.push(marker);
    }

    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)) {
      const userMarker = new mapsApi.Marker({
        position: { lat: userLocation.lat, lng: userLocation.lng },
        map,
        title: 'Your browser location (local only)',
        icon: {
          path: mapsApi.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#3478d4',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 3,
        },
        zIndex: 11,
      });
      overlaysRef.current.push(userMarker);
    }

    const linePoints = !explicitCenter && !focusLocation ? allPolylines.flatMap((line) => line.path) : [];
    if (linePoints.length >= 2) {
      const bounds = new mapsApi.LatLngBounds();
      linePoints.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, 36);
    } else {
      map.panTo(computedCenter);
      map.setZoom(computedZoom);
    }
  }, [
    mapsApi,
    allPolylines,
    visibleStops,
    visibleBuses,
    userLocation,
    explicitCenter,
    focusLocation,
    computedCenter,
    computedZoom,
    onSelectStop,
    onSelectBus,
    onDirectionsRequest,
  ]);

  return (
    <div className={`passenger-map ${className}`.trim()} style={{ height }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {resolvedTag && (
        <span className="passenger-map-tag">
          <Radio size={13} /> {resolvedTag}
        </span>
      )}
      {showLegend && (
        <div className="map-legend">
          <span><i className="legend-green-dot" /> Live / Active</span>
          <span><i className="legend-amber-dot" /> Delayed / Aging</span>
        </div>
      )}
    </div>
  );
}

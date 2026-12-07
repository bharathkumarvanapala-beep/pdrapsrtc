import { useEffect, useMemo, useState } from 'react';
import MapShell from '../../../components/MapShell.jsx';
import { apiRequest } from '../../../lib/api.js';
import { getDemoSocket } from '../../../lib/socket.js';

export default function FleetMap() {
  const [buses, setBuses] = useState([]);

  useEffect(() => {
    let alive = true;
    apiRequest('/fleet')
      .then((result) => {
        if (alive) setBuses(result.data ?? []);
      })
      .catch(() => {});

    const socket = getDemoSocket('passenger');
    const updatePositions = (message) => {
      if (!alive) return;
      const positions = new Map((message.positions ?? []).map((bus) => [String(bus.busId), bus]));
      setBuses((current) =>
        current.map((bus) => (positions.has(String(bus._id)) ? { ...bus, ...positions.get(String(bus._id)), _id: bus._id } : bus)),
      );
    };
    socket.on('fleet:positions', updatePositions);
    socket.connect();
    return () => {
      alive = false;
      socket.off('fleet:positions', updatePositions);
      socket.disconnect();
    };
  }, []);

  const markers = useMemo(
    () => buses.filter((bus) => Number.isFinite(bus.location?.lat) && Number.isFinite(bus.location?.lng)),
    [buses],
  );

  const tag = useMemo(() => {
    const hasOfficial = markers.some((bus) => ['authorized-gps', 'obu-telemetry', 'authorized-system'].includes(bus.gpsSource ?? bus.location?.source));
    const hasCrew = markers.some((bus) => ['crew-gps', 'crew-live'].includes(bus.gpsSource ?? bus.location?.source));
    if (hasOfficial) return 'OFFICIAL + DEMO FLEET';
    if (hasCrew) return 'CREW + SIMULATED GPS';
    return 'DEMONSTRATION LOCATIONS · SIMULATED GPS';
  }, [markers]);

  return (
    <div className="map-frame">
      <MapShell
        buses={markers}
        center={[15.8, 80.4]}
        zoom={6}
        scrollWheelZoom={false}
        zoomControl={false}
        height="100%"
        tag={tag}
        showLegend
      />
      {!markers.length && <div className="map-loading">Waiting for fleet positions</div>}
    </div>
  );
}

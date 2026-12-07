import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Radio, RefreshCw } from 'lucide-react';
import MapShell from '../../components/MapShell.jsx';
import { fetchFleet, fetchSimulationStatus } from '../../lib/api.js';
import { getDemoSocket } from '../../lib/socket.js';

export default function LiveTracking({ title = 'Live Fleet Tracking', preferredRole = 'admin' }) {
  const [buses, setBuses] = useState([]);
  const [connection, setConnection] = useState('connecting');
  const [simulatorEnabled, setSimulatorEnabled] = useState(null);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    fetchFleet()
      .then((payload) => {
        if (alive) {
          setBuses(payload?.data ?? []);
          setLastUpdate(new Date());
        }
      })
      .catch((requestError) => {
        if (alive) setError(requestError.message);
      });

    fetchSimulationStatus()
      .then((payload) => {
        if (alive) setSimulatorEnabled(Boolean(payload?.data?.enabled));
      })
      .catch(() => {
        if (alive) setSimulatorEnabled(false);
      });

    const socket = getDemoSocket(preferredRole);
    const onConnect = () => {
      if (alive) setConnection('connected');
    };
    const onDisconnect = () => {
      if (alive) setConnection('disconnected');
    };
    const onPositions = (message) => {
      if (!alive) return;
      setBuses((current) => {
        const updates = new Map((message.positions ?? []).map((bus) => [String(bus.busId), bus]));
        return current.map((bus) =>
          updates.has(String(bus._id)) ? { ...bus, ...updates.get(String(bus._id)), _id: bus._id } : bus,
        );
      });
      setLastUpdate(new Date(message.generatedAt ?? Date.now()));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('fleet:positions', onPositions);
    socket.connect();

    return () => {
      alive = false;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('fleet:positions', onPositions);
      socket.disconnect();
    };
  }, [preferredRole]);

  const markers = useMemo(
    () => buses.filter((bus) => Number.isFinite(bus.location?.lat) && Number.isFinite(bus.location?.lng)),
    [buses],
  );

  return (
    <section className="panel live-tracking-panel">
      <div className="live-heading">
        <div>
          <h2>{title}</h2>
          <p>Vehicle positions are simulated for this demonstration.</p>
        </div>
        <div className="live-badges">
          <div className={`connection-pill ${connection}`}>
            <span />
            Socket {connection}
          </div>
          <div className={`connection-pill ${simulatorEnabled ? 'connected' : 'disconnected'}`}>
            <span />
            GPS simulation {simulatorEnabled ? 'running' : simulatorEnabled === false ? 'stopped' : 'checking'}
          </div>
        </div>
      </div>

      {error && (
        <div className="inline-alert error">
          <AlertCircle size={15} />
          <span>{error}. Start the backend to load the demo fleet.</span>
        </div>
      )}

      <div style={{ margin: '14px 0' }}>
        <MapShell
          buses={markers}
          height="325px"
          zoom={6}
          showLegend
          tag="SIMULATED GPS · DEMO FLEET"
        />
      </div>

      <div className="live-data-head">
        <strong>Sample fleet locations</strong>
        <span>
          {lastUpdate ? (
            <>Updated {lastUpdate.toLocaleTimeString()}</>
          ) : (
            <>
              <RefreshCw size={12} /> Waiting for first update
            </>
          )}
        </span>
      </div>

      <div className="module-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Vehicle</th>
              <th>Route</th>
              <th>State</th>
              <th>Speed</th>
              <th>ETA</th>
              <th>GPS source</th>
            </tr>
          </thead>
          <tbody>
            {markers.map((bus) => (
              <tr key={bus._id}>
                <td>{bus.busNumber}</td>
                <td>{bus.routeName}</td>
                <td>
                  <span className={`status-pill ${bus.status === 'delayed' ? 'delayed' : 'on-time'}`}>
                    <i />
                    {bus.status}
                  </span>
                </td>
                <td>{bus.speedKph ?? 0} km/h</td>
                <td>{bus.etaMinutes != null ? `~${bus.etaMinutes} min` : 'Stopped / N/A'}</td>
                <td>
                  <span className="source-label">{bus.gpsSource ?? bus.location?.source ?? 'simulated'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="module-note">
        <Radio size={15} />
        <span>Socket.IO live updates are sent by the local simulator every 5 seconds. This is not a real vehicle GPS feed.</span>
      </div>
    </section>
  );
}

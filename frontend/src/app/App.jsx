import { Component, Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import PortalLayout from '../components/PortalLayout.jsx';
import { portals } from '../data/portals.js';

class PortalErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected rendering error.' };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="panel" style={{ margin: '24px auto', maxWidth: 640, padding: 24 }}>
        <h2 style={{ marginTop: 0 }}>Unable to load this view</h2>
        <p style={{ color: '#516771', marginBottom: 16 }}>
          {this.state.errorMessage} The rest of APSRTC Smart Track remains available.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button button-primary"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
          >
            Retry view
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
          <a className="button button-secondary" href="/passenger">
            Passenger Home
          </a>
        </div>
      </div>
    );
  }
}

const Overview = lazy(() => import('../features/overview/Overview.jsx'));
const PortalPage = lazy(() => import('../features/portals/PortalPage.jsx'));

// Passenger Portal
const PassengerHome = lazy(() => import('../features/passenger/PassengerHome.jsx'));
const JourneyPlanner = lazy(() => import('../features/passenger/JourneyPlanner.jsx'));
const PassengerTracking = lazy(() => import('../features/passenger/PassengerTracking.jsx'));
const StopExplorer = lazy(() => import('../features/passenger/StopExplorer.jsx'));
const StationGuide = lazy(() => import('../features/passenger/StationGuide.jsx'));
const FollowJourney = lazy(() => import('../features/passenger/FollowJourney.jsx'));
const Reservations = lazy(() => import('../features/passenger/Reservations.jsx'));
const JourneyAssistance = lazy(() => import('../features/passenger/JourneyAssistance.jsx'));
const AiAssistant = lazy(() => import('../features/passenger/AiAssistant.jsx'));
const PassengerComplaints = lazy(() => import('../features/passenger/PassengerComplaints.jsx'));
const PassengerProfile = lazy(() => import('../features/passenger/PassengerProfile.jsx'));

// Crew Portal
const CrewDashboard = lazy(() => import('../features/crew/CrewDashboard.jsx'));
const CrewDuty = lazy(() => import('../features/crew/CrewDuty.jsx'));
const CrewTripManager = lazy(() => import('../features/crew/CrewTripManager.jsx'));
const CrewGpsStatus = lazy(() => import('../features/crew/CrewGpsStatus.jsx'));
const CrewOperations = lazy(() => import('../features/crew/CrewOperations.jsx'));
const CrewSafety = lazy(() => import('../features/crew/CrewSafety.jsx'));

// Administration Portal
const AdminFleet = lazy(() => import('../features/admin/AdminFleet.jsx'));
const AdminDepots = lazy(() => import('../features/admin/AdminDepots.jsx'));
const AdminRoutes = lazy(() => import('../features/admin/AdminRoutes.jsx'));
const AdminStops = lazy(() => import('../features/admin/AdminStops.jsx'));
const AdminTrips = lazy(() => import('../features/admin/AdminTrips.jsx'));
const AdminCrew = lazy(() => import('../features/admin/AdminCrew.jsx'));
const AdminBookings = lazy(() => import('../features/admin/AdminBookings.jsx'));
const AdminComplaints = lazy(() => import('../features/admin/AdminComplaints.jsx'));
const AdminIncidents = lazy(() => import('../features/admin/AdminIncidents.jsx'));
const AdminReports = lazy(() => import('../features/admin/AdminReports.jsx'));

// Smart Intelligence Portal
const IntelligenceOverview = lazy(() => import('../features/intelligence/IntelligenceOverview.jsx'));
const EtaAnalytics = lazy(() => import('../features/intelligence/EtaAnalytics.jsx'));
const DelayAnalysis = lazy(() => import('../features/intelligence/DelayAnalysis.jsx'));
const RoutePerformance = lazy(() => import('../features/intelligence/RoutePerformance.jsx'));
const HistoricalData = lazy(() => import('../features/intelligence/HistoricalData.jsx'));
const AnomalyDetection = lazy(() => import('../features/intelligence/AnomalyDetection.jsx'));

function renderRouteElement(portal, item) {
  switch (item.path) {
    // Passenger
    case '/passenger':
      return <PassengerHome />;
    case '/passenger/routes':
      return <JourneyPlanner />;
    case '/passenger/tracking':
      return <PassengerTracking />;
    case '/passenger/stops':
      return <StopExplorer />;
    case '/passenger/station-guide':
      return <StationGuide />;
    case '/passenger/follow-journey':
      return <FollowJourney />;
    case '/passenger/reservations':
      return <Reservations />;
    case '/passenger/assistance':
      return <JourneyAssistance />;
    case '/passenger/assistant':
      return <AiAssistant />;
    case '/passenger/complaints':
      return <PassengerComplaints />;
    case '/passenger/profile':
      return <PassengerProfile />;

    // Crew
    case '/crew':
      return <CrewDashboard />;
    case '/crew/assigned-bus':
      return <CrewDuty />;
    case '/crew/active-trip':
      return <CrewTripManager />;
    case '/crew/gps-status':
      return <CrewGpsStatus />;
    case '/crew/operations':
      return <CrewOperations />;
    case '/crew/report-delay':
      return <CrewSafety key="crew-delay" initialTab="delay" />;
    case '/crew/report-incident':
      return <CrewSafety key="crew-incident" initialTab="incident" />;
    case '/crew/safety':
      return <CrewSafety key="crew-sos" initialTab="sos" />;

    // Administration
    case '/admin':
      return <Overview portal={portal} />;
    case '/admin/live-fleet':
      return <AdminFleet key="admin-live" initialTab="live" />;
    case '/admin/depots':
      return <AdminDepots />;
    case '/admin/buses':
      return <AdminFleet key="admin-buses" initialTab="buses" />;
    case '/admin/routes':
      return <AdminRoutes />;
    case '/admin/stops':
      return <AdminStops />;
    case '/admin/trips':
      return <AdminTrips />;
    case '/admin/crew':
      return <AdminCrew />;
    case '/admin/bookings':
      return <AdminBookings />;
    case '/admin/complaints':
      return <AdminComplaints />;
    case '/admin/incidents':
      return <AdminIncidents />;
    case '/admin/reports':
      return <AdminReports />;

    // Smart Intelligence
    case '/intelligence':
      return <IntelligenceOverview />;
    case '/intelligence/eta-analytics':
      return <EtaAnalytics />;
    case '/intelligence/delay-analysis':
      return <DelayAnalysis />;
    case '/intelligence/route-performance':
      return <RoutePerformance />;
    case '/intelligence/historical-data':
      return <HistoricalData />;
    case '/intelligence/anomaly-detection':
      return <AnomalyDetection />;

    default:
      return item.path === portal.home
        ? <Overview portal={portal} />
        : <PortalPage portal={portal} item={item} />;
  }
}

function RouteFallback() {
  return (
    <div className="loading-row" style={{ padding: '28px' }}>
      <Loader2 size={16} className="spin" />
      <span>Loading portal view…</span>
    </div>
  );
}

function PortalRoutes({ portal }) {
  const location = useLocation();
  const homeItem = portal.items.find((item) => item.path === portal.home) ?? portal.items[0];
  const subItems = portal.items.filter((item) => item.path !== portal.home);

  return (
    <PortalLayout portal={portal}>
      <PortalErrorBoundary resetKey={location.pathname}>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route index element={renderRouteElement(portal, homeItem)} />
            {subItems.map((item) => (
              <Route
                key={item.path}
                path={item.path.slice(portal.base.length + 1)}
                element={renderRouteElement(portal, item)}
              />
            ))}
            <Route path="*" element={<Navigate to={portal.base} replace />} />
          </Routes>
        </Suspense>
      </PortalErrorBoundary>
    </PortalLayout>
  );
}

export default function App() {
  return (
    <PortalErrorBoundary resetKey="root">
      <Routes>
        {portals.map((portal) => (
          <Route key={portal.id} path={`${portal.base}/*`} element={<PortalRoutes portal={portal} />} />
        ))}
        <Route path="*" element={<Navigate to="/passenger" replace />} />
      </Routes>
    </PortalErrorBoundary>
  );
}

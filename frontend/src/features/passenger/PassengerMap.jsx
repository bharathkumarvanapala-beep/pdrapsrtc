import MapShell from '../../components/MapShell.jsx';

export default function PassengerMap({
  stops = [],
  buses = [],
  polylines = [],
  directionsPolyline = null,
  routeAlternatives = [],
  userLocation = null,
  selectedRoute = null,
  guideToStop = null,
  onSelectStop,
  onSelectBus,
  onDirectionsRequest,
  height = '390px',
  focusLocation = null,
  showLegend = false,
  tag = 'auto',
}) {
  return (
    <MapShell
      stops={stops}
      buses={buses}
      polylines={polylines}
      directionsPolyline={directionsPolyline}
      routeAlternatives={routeAlternatives}
      selectedRoute={selectedRoute}
      userLocation={userLocation}
      guideToStop={guideToStop}
      focusLocation={focusLocation}
      onSelectStop={onSelectStop}
      onSelectBus={onSelectBus}
      onDirectionsRequest={onDirectionsRequest}
      height={height}
      showLegend={showLegend}
      tag={tag}
    />
  );
}

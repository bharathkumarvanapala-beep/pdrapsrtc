import Bus from './Bus.js';
import Route from './Route.js';
import Stop from './Stop.js';
import Trip from './Trip.js';
import Crew from './Crew.js';
import Complaint from './Complaint.js';
import Incident from './Incident.js';
import Passenger from './Passenger.js';
import Depot from './Depot.js';
import Booking from './Booking.js';
import AssistanceRequest from './AssistanceRequest.js';
import LostProperty from './LostProperty.js';
import SosAlert from './SosAlert.js';
import Notification from './Notification.js';
import KnowledgeDoc from './KnowledgeDoc.js';
import UserAccount from './UserAccount.js';
import VehicleLocation from './VehicleLocation.js';

export const models = {
  buses: Bus,
  routes: Route,
  stops: Stop,
  trips: Trip,
  crew: Crew,
  passengers: Passenger,
  complaints: Complaint,
  incidents: Incident,
  depots: Depot,
  bookings: Booking,
  assistanceRequests: AssistanceRequest,
  lostProperty: LostProperty,
  sosAlerts: SosAlert,
  notifications: Notification,
  knowledgeDocs: KnowledgeDoc,
  users: UserAccount,
  vehicleLocations: VehicleLocation,
};

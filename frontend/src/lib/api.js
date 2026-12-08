const apiRoot = (import.meta.env?.VITE_API_URL ?? '').replace(/\/+$/, '');
const AUTH_SESSION_EVENT = 'apsrtc:auth-changed';

function notifyAuthChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(AUTH_SESSION_EVENT));
}

export function onAuthChange(handler) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AUTH_SESSION_EVENT, handler);
  return () => window.removeEventListener(AUTH_SESSION_EVENT, handler);
}

export async function apiRequest(path, { token, ...options } = {}) {
  const headers = new Headers(options.headers ?? {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const authToken = token ?? readActiveToken();
  if (authToken && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${authToken}`);
  const response = await fetch(`${apiRoot}/api${path}`, { ...options, headers });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message ?? `Request failed (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

export function setAuthSession(role, payload) {
  if (typeof localStorage === 'undefined' || !payload?.token) return;
  const session = { token: payload.token, user: payload.user ?? null, demo: Boolean(payload.demo) };
  localStorage.setItem(`apsrtc.demo.${role}`, payload.token);
  localStorage.setItem(`apsrtc.session.${role}`, JSON.stringify(session));
  localStorage.setItem('apsrtc.active.role', role);
  notifyAuthChange();
}

export function clearAuthSession(role) {
  if (typeof localStorage === 'undefined') return;
  if (role) {
    localStorage.removeItem(`apsrtc.demo.${role}`);
    localStorage.removeItem(`apsrtc.session.${role}`);
    if (localStorage.getItem('apsrtc.active.role') === role) localStorage.removeItem('apsrtc.active.role');
  } else {
    ['passenger', 'crew', 'admin', 'intelligence'].forEach((entry) => {
      localStorage.removeItem(`apsrtc.demo.${entry}`);
      localStorage.removeItem(`apsrtc.session.${entry}`);
    });
    localStorage.removeItem('apsrtc.active.role');
  }
  notifyAuthChange();
}

export function readDemoToken(role) {
  if (typeof localStorage === 'undefined' || !role) return '';
  return localStorage.getItem(`apsrtc.demo.${role}`) ?? '';
}

export function readActiveToken(preferredRole) {
  if (typeof localStorage === 'undefined') return '';
  const role = preferredRole || localStorage.getItem('apsrtc.active.role') || '';
  if (role) {
    const direct = localStorage.getItem(`apsrtc.demo.${role}`);
    if (direct) return direct;
  }
  for (const fallback of ['passenger', 'crew', 'admin', 'intelligence']) {
    const token = localStorage.getItem(`apsrtc.demo.${fallback}`);
    if (token) return token;
  }
  return '';
}

export function readActiveUser(preferredRole) {
  if (typeof localStorage === 'undefined') return null;
  const role = preferredRole || localStorage.getItem('apsrtc.active.role') || '';
  if (!role) return null;
  try {
    const raw = localStorage.getItem(`apsrtc.session.${role}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.user ?? null;
  } catch {
    return null;
  }
}

export async function createDemoSession(role, profileId) {
  const payload = await apiRequest('/auth/demo-session', {
    method: 'POST',
    body: JSON.stringify(profileId ? { role, profileId } : { role }),
  });
  setAuthSession(role, payload);
  return payload;
}

export async function registerAccount(data) {
  const payload = await apiRequest('/auth/register', { method: 'POST', body: JSON.stringify(data) });
  const role = payload.user?.role ?? data.role ?? 'passenger';
  setAuthSession(role, payload);
  return payload;
}

export async function loginAccount(data) {
  const payload = await apiRequest('/auth/login', { method: 'POST', body: JSON.stringify(data) });
  const role = payload.user?.role ?? 'passenger';
  setAuthSession(role, payload);
  return payload;
}

export async function logoutAccount(role) {
  const token = readDemoToken(role) || readActiveToken(role);
  try {
    if (token) await apiRequest('/auth/logout', { method: 'POST', token });
  } catch {
    // Ignore logout transport errors; always clear local session state.
  }
  clearAuthSession(role);
}

export const fetchCurrentUser = (token) => apiRequest('/auth/me', { token });
export const fetchAuthStatus = () => apiRequest('/auth/status');
export const fetchStaffUsers = (token) => apiRequest('/auth/users', { token: token || readDemoToken('admin') });
export const createStaffUser = (data, token) => apiRequest('/auth/users', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('admin') });
export const updateStaffUser = (id, data, token) => apiRequest(`/auth/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data), token: token || readDemoToken('admin') });

// Journeys, Paderu network, Stops & Live Fleet
function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const searchJourneys = (params = {}) => apiRequest(`/journeys/search${toQuery(params)}`);
export const fetchPaderuNetwork = () => apiRequest('/journeys/paderu-network');
export const fetchStops = (params = {}) => apiRequest(`/stops${toQuery(params)}`);
export const fetchStopById = (id) => apiRequest(`/stops/${encodeURIComponent(id)}`);
export const fetchStopEta = (id) => apiRequest(`/stops/${encodeURIComponent(id)}/eta`);
export const fetchFleet = () => apiRequest('/fleet');
export const fetchEtaStops = (params = {}) => apiRequest(`/eta/stops${toQuery(params)}`);
export const fetchSimulationStatus = () => apiRequest('/simulation/status');

// Passenger Account, Saved Data & Complaints
export const fetchPassengerMe = (token) => apiRequest('/passenger/me', { token: token || readDemoToken('passenger') });
export const updatePassengerMe = (data, token) => apiRequest('/passenger/me', { method: 'PATCH', body: JSON.stringify(data), token: token || readDemoToken('passenger') });
export const fetchPassengerComplaints = (token) => apiRequest('/passenger/complaints', { token: token || readDemoToken('passenger') });
export const createComplaint = (data, token) => apiRequest('/complaints', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('passenger') });
export const addSavedPassenger = (data, token) => apiRequest('/passenger/saved-passengers', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('passenger') });
export const removeSavedPassenger = (id, token) => apiRequest(`/passenger/saved-passengers/${encodeURIComponent(id)}`, { method: 'DELETE', token: token || readDemoToken('passenger') });
export const addSavedJourney = (data, token) => apiRequest('/passenger/saved-journeys', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('passenger') });
export const removeSavedJourney = (id, token) => apiRequest(`/passenger/saved-journeys/${encodeURIComponent(id)}`, { method: 'DELETE', token: token || readDemoToken('passenger') });

// Bookings & Digital Tickets
export const fetchTripSeats = (tripId) => apiRequest(`/bookings/trips/${encodeURIComponent(tripId)}/seats`);
export const createBooking = (data, token) => apiRequest('/bookings', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('passenger') });
export const fetchBookings = (params = {}, token) => apiRequest(`/bookings${toQuery(params)}`, { token: token || readActiveToken() });
export const fetchBookingById = (id, token) => apiRequest(`/bookings/${encodeURIComponent(id)}`, { token: token || readActiveToken() });
export const cancelBooking = (id, reason, token) => apiRequest(`/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: JSON.stringify({ reason }), token: token || readActiveToken() });
export const verifyBookingPnr = (pnr, token) => apiRequest(`/bookings/verify/${encodeURIComponent(pnr)}`, { token: token || readActiveToken('crew') });

// Crew Operations
export const fetchCrewMe = (token) => apiRequest('/crew/me', { token: token || readDemoToken('crew') });
export const updateCrewDuty = (data, token) => apiRequest('/crew/me/duty', { method: 'PATCH', body: JSON.stringify(data), token: token || readDemoToken('crew') });
export const fetchCrewTrips = (token) => apiRequest('/crew/trips', { token: token || readDemoToken('crew') });
export const crewTripAction = (tripId, action, data = {}, token) => apiRequest(`/crew/trips/${encodeURIComponent(tripId)}/${action}`, { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('crew') });
export const updateTripOccupancy = (tripId, data, token) => apiRequest(`/crew/trips/${encodeURIComponent(tripId)}/occupancy`, { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('crew') });
export const pushCrewGps = (data, token) => apiRequest('/crew/gps', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('crew') });
export const createIncident = (data, token) => apiRequest('/incidents', { method: 'POST', body: JSON.stringify(data), token: token || readActiveToken('crew') });

// Assistance, Lost Property, SOS & Notifications
export const createAssistanceRequest = (data, token) => apiRequest('/assistance', { method: 'POST', body: JSON.stringify(data), token: token || readActiveToken('passenger') });
export const fetchAssistanceRequests = (params = {}, token) => apiRequest(`/assistance${toQuery(params)}`, { token: token || readActiveToken() });
export const updateAssistanceRequest = (id, data, token) => apiRequest(`/assistance/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data), token: token || readActiveToken('crew') });

export const createLostProperty = (data, token) => apiRequest('/lost-property', { method: 'POST', body: JSON.stringify(data), token: token || readActiveToken() });
export const fetchLostProperty = (params = {}, token) => apiRequest(`/lost-property${toQuery(params)}`, { token: token || readActiveToken() });
export const updateLostProperty = (id, data, token) => apiRequest(`/lost-property/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data), token: token || readActiveToken('crew') });

export const createSosAlert = (data, token) => apiRequest('/sos', { method: 'POST', body: JSON.stringify(data), token: token || readActiveToken() });
export const fetchSosAlerts = (params = {}, token) => apiRequest(`/sos${toQuery(params)}`, { token: token || readActiveToken('admin') });
export const updateSosAlert = (id, data, token) => apiRequest(`/sos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data), token: token || readActiveToken('admin') });

export const fetchNotifications = (token) => apiRequest('/notifications', { token: token || readActiveToken() });
export const markNotificationRead = (id, token) => apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH', token: token || readActiveToken() });
export const broadcastNotification = (data, token) => apiRequest('/notifications/broadcast', { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('admin') });

// Admin Resource CRUD & Simulation
export const fetchResource = (resource, params = {}, token) => apiRequest(`/${resource}${toQuery(params)}`, { token: token || readDemoToken('admin') });
export const createResource = (resource, data, token) => apiRequest(`/${resource}`, { method: 'POST', body: JSON.stringify(data), token: token || readDemoToken('admin') });
export const updateResource = (resource, id, data, token) => apiRequest(`/${resource}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data), token: token || readDemoToken('admin') });
export const deleteResource = (resource, id, token) => apiRequest(`/${resource}/${encodeURIComponent(id)}`, { method: 'DELETE', token: token || readDemoToken('admin') });
export const controlSimulation = (action, token) => apiRequest(`/simulation/${action}`, { method: 'POST', token: token || readDemoToken('admin') });

// Analytics & AI Assistant
export const fetchAnalytics = (kind, params = {}, token) => apiRequest(`/analytics/${kind}${toQuery(params)}`, { token: token || readActiveToken('intelligence') || readDemoToken('admin') });
export const sendAiChat = (data, token) => apiRequest('/ai/chat', { method: 'POST', body: JSON.stringify(data), token: token || readActiveToken() });
export const fetchAiInsights = (token) => apiRequest('/ai/insights', { token: token || readActiveToken('intelligence') || readDemoToken('admin') });

// Google Maps Platform Proxy & Fallback
export const fetchMapsConfig = () => apiRequest('/maps/config');
export const computeRoadRoute = (data) => apiRequest('/maps/routes', { method: 'POST', body: JSON.stringify(data) });
export const searchPlaces = (params = {}) => apiRequest(`/maps/places${toQuery(params)}`);

// Real-Time Bus GPS Tracking & History
export const fetchGpsFleet = (params = {}) => apiRequest(`/gps/fleet${toQuery(params)}`);
export const fetchGpsBus = (id) => apiRequest(`/gps/buses/${encodeURIComponent(id)}`);
export const fetchBusGpsHistory = (id, params = {}) => apiRequest(`/gps/buses/${encodeURIComponent(id)}/history${toQuery(params)}`);
export const ingestGpsTelemetry = (data, { token, apiKey } = {}) => {
  const headers = apiKey ? { 'x-gps-api-key': apiKey } : undefined;
  return apiRequest('/gps/ingest', { method: 'POST', body: JSON.stringify(data), token, headers });
};

import { z } from 'zod';

const boundedText = (max = 120) => z.string().trim().min(1).max(max);

export const busSchema = z.object({
  busNumber: boundedText(32),
  registrationNumber: boundedText(32),
  serviceNumber: z.string().trim().max(32).optional().default(''),
  routeId: z.string().trim().max(32).optional().default(''),
  crewId: z.string().trim().max(80).nullable().optional().default(null),
  depotId: z.string().trim().max(80).nullable().optional().default(null),
  busType: z.enum(['Pallevelugu', 'Express', 'Ultra Deluxe', 'Super Luxury', 'Metro Express', 'Indra']).optional().default('Express'),
  capacity: z.coerce.number().int().min(10).max(100).optional().default(40),
  amenities: z.array(z.string().trim().max(60)).max(20).optional().default([]),
  status: z.enum(['active', 'delayed', 'maintenance', 'offline']).optional().default('active'),
  gpsSource: z.enum(['simulated', 'crew-gps', 'authorized-gps', 'obu-telemetry', 'none']).optional(),
  gpsProvider: z.string().trim().max(60).optional(),
  trackingStatus: z.enum(['live', 'aging', 'stale', 'unavailable', 'simulated']).optional(),
  speedKph: z.coerce.number().min(0).max(140).optional().default(0),
  occupancyPercent: z.coerce.number().min(0).max(100).optional().default(0),
});

export const routeSchema = z.object({
  code: boundedText(32),
  name: boundedText(140),
  origin: boundedText(100),
  destination: boundedText(100),
  via: z.array(z.string().trim().max(100)).max(30).optional().default([]),
  distanceKm: z.coerce.number().min(0).max(2000),
  estimatedDurationMins: z.coerce.number().int().positive().max(3000),
  stops: z.array(z.string().trim().max(120)).max(100).optional().default([]),
  path: z.array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })).max(300).optional().default([]),
  depotId: z.string().trim().max(80).nullable().optional().default(null),
  busTypes: z.array(z.string().trim().max(40)).max(10).optional().default(['Express']),
  serviceType: z.string().trim().max(80).optional().default('Express'),
  isGhat: z.boolean().optional().default(false),
  baseFare: z.coerce.number().min(0).max(2000).optional().default(15),
  farePerKm: z.coerce.number().min(0).max(50).optional().default(1.2),
  active: z.boolean().optional().default(true),
});

export const stopSchema = z.object({
  code: boundedText(32),
  name: boundedText(120),
  city: boundedText(100),
  mandal: z.string().trim().max(100).optional().default(''),
  district: z.string().trim().max(100).optional().default(''),
  depotId: z.string().trim().max(80).nullable().optional().default(null),
  isHub: z.boolean().optional().default(false),
  facilities: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  accessibilityFeatures: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  enquiryPhone: z.string().trim().max(40).optional().default(''),
  location: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }),
  routeCodes: z.array(z.string().trim().max(32)).max(100).optional().default([]),
});

export const depotSchema = z.object({
  code: boundedText(32),
  name: boundedText(140),
  district: boundedText(100),
  region: z.string().trim().max(100).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  enquiryPhones: z.array(z.string().trim().max(40)).max(10).optional().default([]),
  email: z.string().trim().max(120).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  location: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).optional(),
  active: z.boolean().optional().default(true),
});

export const tripSchema = z.object({
  tripCode: boundedText(40),
  serviceNumber: z.string().trim().max(24).optional().default(''),
  routeId: boundedText(32),
  busId: boundedText(80),
  crewId: boundedText(80),
  depotId: z.string().trim().max(80).nullable().optional().default(null),
  busType: z.string().trim().max(40).optional().default('Express'),
  direction: z.enum(['forward', 'reverse']).optional().default('forward'),
  scheduledDeparture: z.coerce.date(),
  estimatedArrival: z.coerce.date().optional(),
  status: z.enum(['scheduled', 'boarding', 'in_progress', 'completed', 'delayed', 'cancelled']).optional().default('scheduled'),
  delayMinutes: z.coerce.number().int().min(0).max(600).optional().default(0),
  delayReason: z.string().trim().max(500).optional().default(''),
  fare: z.coerce.number().min(0).max(10000).optional().default(0),
  capacity: z.coerce.number().int().min(10).max(100).optional().default(40),
  occupancyCount: z.coerce.number().int().min(0).max(100).optional().default(0),
});

export const crewSchema = z.object({
  employeeCode: boundedText(32),
  displayName: boundedText(100),
  role: z.enum(['driver', 'conductor', 'supervisor']).optional().default('driver'),
  busId: z.string().trim().max(80).nullable().optional().default(null),
  depotId: z.string().trim().max(80).nullable().optional().default(null),
  dutyStatus: z.enum(['on_duty', 'break', 'off_duty', 'leave']).optional().default('off_duty'),
  phone: z.string().trim().max(24).optional().default(''),
  shift: z.string().trim().max(40).optional().default('Morning'),
});

export const passengerAdminPatchSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  homeCity: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(24).optional(),
  accessibilityNotes: z.string().trim().max(300).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.');

export const passengerMePatchSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  homeCity: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(24).optional(),
  favoriteRouteCodes: z.array(z.string().trim().max(32)).max(30).optional(),
  favoriteStops: z.array(z.string().trim().max(32)).max(30).optional(),
  accessibilityNotes: z.string().trim().max(300).optional(),
  notificationPreferences: z.object({
    delayAlerts: z.boolean().optional(),
    boardingAlerts: z.boolean().optional(),
    serviceAdvisories: z.boolean().optional(),
  }).optional(),
  trustedContact: z.object({
    name: z.string().trim().max(80).optional().default(''),
    contact: z.string().trim().max(80).optional().default(''),
  }).optional(),
  activeFollowPlan: z.object({
    origin: z.string().trim().max(120).optional().default(''),
    destination: z.string().trim().max(120).optional().default(''),
    busId: z.string().trim().max(80).optional().default(''),
    busNumber: z.string().trim().max(40).optional().default(''),
    activeSegmentIndex: z.coerce.number().int().min(0).max(10).optional().default(0),
    durationMins: z.coerce.number().min(0).max(3000).optional(),
    transferCount: z.coerce.number().int().min(0).max(10).optional(),
    selectedAt: z.string().trim().max(60).optional(),
    label: z.string().trim().max(100).optional(),
    segments: z.array(z.record(z.string(), z.any())).max(5).optional().default([]),
  }).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.');

export const savedPassengerSchema = z.object({
  name: boundedText(100),
  age: z.coerce.number().int().min(1).max(120).optional(),
  gender: z.enum(['female', 'male', 'other', 'prefer_not_to_say']).optional().default('prefer_not_to_say'),
  concessionType: z.enum(['none', 'senior_citizen', 'student', 'divyangjan']).optional().default('none'),
});

export const savedJourneySchema = z.object({
  label: z.string().trim().max(80).optional().default(''),
  from: boundedText(100),
  to: boundedText(100),
  preferredBusType: z.string().trim().max(40).optional().default(''),
});

const safeImageDataUrl = z.string().max(200_000).refine(
  (value) => !value || /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
  'Attachment preview must be a valid PNG/JPEG/WEBP data URL.',
);

export const complaintSchema = z.object({
  category: z.enum(['service', 'staff', 'cleanliness', 'accessibility', 'safety', 'other']).default('other'),
  description: boundedText(2000),
  routeCode: z.string().trim().max(32).optional().default(''),
  busNumber: z.string().trim().max(32).optional().default(''),
  serviceNumber: z.string().trim().max(32).optional().default(''),
  journeyDate: z.string().trim().max(32).optional().default(''),
  attachmentMeta: z.object({
    name: z.string().trim().max(120).optional().default(''),
    mimeType: z.string().trim().max(60).optional().default(''),
    sizeBytes: z.coerce.number().int().min(0).max(5_000_000).optional().default(0),
    previewDataUrl: safeImageDataUrl.optional().default(''),
  }).optional(),
});

export const complaintAdminPatchSchema = z.object({
  status: z.enum(['received', 'reviewing', 'resolved']).optional(),
  adminResponse: z.string().trim().max(2000).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide status or adminResponse to update.');

export const incidentSchema = z.object({
  type: z.enum(['delay', 'breakdown', 'safety', 'traffic', 'other']).default('other'),
  severity: z.enum(['low', 'medium', 'high', 'critical']).default('low'),
  description: boundedText(2000),
  busId: z.string().trim().max(64).optional().default(''),
  routeCode: z.string().trim().max(32).optional().default(''),
  tripId: z.string().trim().max(64).optional().default(''),
  location: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).optional(),
});

export const incidentAdminPatchSchema = z.object({
  status: z.enum(['open', 'monitoring', 'closed']).optional(),
  resolutionNotes: z.string().trim().max(2000).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide status or resolutionNotes to update.');

export const assistanceSchema = z.object({
  tripId: z.string().trim().max(80).optional().default(''),
  busId: z.string().trim().max(80).optional().default(''),
  stopCode: z.string().trim().max(32).optional().default(''),
  category: z.enum(['wheelchair', 'elderly', 'medical', 'luggage', 'boarding_help', 'other']).default('boarding_help'),
  description: boundedText(1000),
});

export const assistanceUpdateSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'in_progress', 'resolved']).optional(),
  crewNotes: z.string().trim().max(1000).optional(),
  resolutionNote: z.string().trim().max(1000).optional(),
}).transform(({ resolutionNote, ...rest }) => ({
  ...rest,
  ...(rest.crewNotes === undefined && resolutionNote !== undefined ? { crewNotes: resolutionNote } : {}),
})).refine((value) => Object.keys(value).length > 0, 'Provide status or crewNotes.');

export const lostPropertySchema = z.object({
  tripId: z.string().trim().max(80).optional().default(''),
  busId: z.string().trim().max(80).optional().default(''),
  routeCode: z.string().trim().max(32).optional().default(''),
  depotId: z.string().trim().max(80).optional().default(''),
  itemSummary: z.string().trim().max(150).optional(),
  itemName: z.string().trim().max(150).optional(),
  description: boundedText(1500),
  contactInfo: z.string().trim().max(200).optional().default(''),
}).transform(({ itemName, itemSummary, ...rest }) => ({
  ...rest,
  itemSummary: (itemSummary || itemName || '').trim(),
})).refine((value) => value.itemSummary.length >= 1, {
  message: 'Item summary or name is required.',
  path: ['itemSummary'],
});

export const lostPropertyUpdateSchema = z.object({
  status: z.enum(['reported', 'found_by_crew', 'at_depot', 'claimed', 'closed']).optional(),
  depotId: z.string().trim().max(80).optional(),
  claimNotes: z.string().trim().max(1000).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide fields to update.');

export const sosSchema = z.object({
  tripId: z.string().trim().max(80).optional().default(''),
  busId: z.string().trim().max(80).optional().default(''),
  routeCode: z.string().trim().max(32).optional().default(''),
  location: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).optional(),
  message: boundedText(1000),
  severity: z.enum(['high', 'critical']).optional().default('critical'),
});

export const sosUpdateSchema = z.object({
  status: z.enum(['active', 'acknowledged', 'dispatched', 'resolved']).optional(),
  resolutionNotes: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(1000).optional(),
}).transform(({ notes, ...rest }) => ({
  ...rest,
  ...(rest.resolutionNotes === undefined && notes !== undefined ? { resolutionNotes: notes } : {}),
})).refine((value) => Object.keys(value).length > 0, 'Provide status or resolutionNotes.');

export const notificationBroadcastSchema = z.object({
  recipientRole: z.enum(['all', 'passenger', 'crew', 'admin', 'intelligence']).default('all'),
  recipientId: z.string().trim().max(80).nullable().optional().default(null),
  title: boundedText(160),
  message: boundedText(1000),
  type: z.enum(['info', 'success', 'warning', 'alert', 'delay', 'advisory', 'booking', 'sos', 'assistance', 'system']).default('advisory'),
  relatedCollection: z.string().trim().max(40).optional().default(''),
  relatedId: z.string().trim().max(80).optional().default(''),
});

function stripDefaultAndMakeOptional(field) {
  let current = field;
  while (current?._zod?.def?.type === 'default' || current?._zod?.def?.type === 'optional') {
    current = typeof current.unwrap === 'function' ? current.unwrap() : current._zod.def.innerType;
  }
  return current.optional();
}

export function nonEmptyPartial(schema) {
  const partialShape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [key, stripDefaultAndMakeOptional(field)]),
  );
  return z.object(partialShape).refine(
    (value) => Object.values(value).some((entry) => entry !== undefined),
    'Provide at least one field to update.',
  );
}

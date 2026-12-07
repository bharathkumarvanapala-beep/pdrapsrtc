import { env } from '../config/env.js';
import { listRecords } from './repository.js';
import * as journeyService from './journey.service.js';
import { estimateStopEtas } from './eta.service.js';
import { enrichBusTelemetry } from './gpsTracking.service.js';
import {
  buildGoogleMapsDirectionsUrl,
  computeRoadRoute,
  isServerGoogleMapsEnabled,
} from './googleMaps.service.js';
import {
  analyzeDelays,
  analyzeRoutePerformance,
  detectDemoAnomalies,
  summarizeOperations,
} from './analytics.service.js';
import {
  asksForUnverifiedSchedule,
  buildMultilingualPlaceIndex,
  detectLanguage,
  extractMultilingualPlaces,
  getMultilingualPhrases,
  normalizeText,
  resolveCanonicalPlace,
  retrieveKnowledge,
} from './ragRetrieval.service.js';
import { verifiedOfficialLinks } from '../data/knowledge.data.js';
import { paderuDepot, paderuNetwork, paderuRoutes } from '../data/paderu.data.js';

const BUS_TYPE_TERMS = [
  { key: 'Pallevelugu', pattern: /\b(pallevelugu|palle velugu)\b/i },
  { key: 'Express', pattern: /\b(express)\b/i },
  { key: 'Ultra Deluxe', pattern: /\b(ultra\s*deluxe)\b/i },
  { key: 'Super Luxury', pattern: /\b(super\s*luxury)\b/i },
  { key: 'Metro Express', pattern: /\b(metro\s*express)\b/i },
];

const OUT_OF_SCOPE_CITIES = [
  'Delhi', 'New Delhi', 'Mumbai', 'Bengaluru', 'Bangalore', 'Chennai', 'Kolkata', 'Pune', 'Jaipur', 'Lucknow',
];

function dedupeBy(items, keyFn) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function extractBusTypeFilter(message, fallback = '') {
  for (const item of BUS_TYPE_TERMS) {
    if (item.pattern.test(message)) return item.key;
  }
  return fallback || '';
}

function cleanMatchedPlace(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/[?.!,]+$/g, '')
    .replace(/\b(bus|buses|route|routes|fare|time|timings|schedule|eta|ticket|ki|ko|ka|se|tak|nundi|varaku)\s*$/i, '')
    .trim();
}

function resolvePlaceAliasOrRaw(raw) {
  const cleaned = cleanMatchedPlace(raw);
  if (!cleaned) return '';
  return resolveCanonicalPlace(cleaned) || cleaned;
}

const NON_PLACE_FILLER_RE = /^(?:i|i want|want|i need|need|go|going|want to go|need to go|travel|how|show|show me|find|bus|buses|route|routes|ticket|tickets|please|can i|where|which)$/i;

function isPlausiblePlacePhrase(phrase) {
  const cleaned = cleanMatchedPlace(phrase);
  if (!cleaned || cleaned.length < 2) return false;
  if (NON_PLACE_FILLER_RE.test(cleaned)) return false;
  if (/^(?:i want|want to|need to|going to|how to|can i|where is)\b/i.test(cleaned)) return false;
  return true;
}

function extractRoutePairFromText(message, placeIndex) {
  const text = String(message ?? '').trim();

  const augmentedIndex = [
    ...placeIndex,
    ...OUT_OF_SCOPE_CITIES.map((city) => ({ pattern: normalizeText(city), canonical: city })),
  ].sort((a, b) => b.pattern.length - a.pattern.length);

  // 1. Multilingual place dictionary match first (handles EN, Telugu Unicode, Hindi Devanagari, and abbreviations cleanly)
  const placesFound = extractMultilingualPlaces(text, augmentedIndex);
  if (placesFound.length >= 2) {
    return {
      from: placesFound[0].canonical,
      to: placesFound[1].canonical,
      explicitPair: true,
    };
  }

  // 2. Explicit English/Telugu/Hindi pair patterns for unknown / out-of-scope cities
  const patterns = [
    /\bfrom\s+([^\n,?.!]{2,40}?)\s+to\s+([^\n,?.!]{2,40}?)(?:[?.!,]|$|\s+(?:via|by|in|at|on|bus|buses|fare|time|timing|timings|schedule|route|eta))/i,
    /\bbetween\s+([^\n,?.!]{2,40}?)\s+and\s+([^\n,?.!]{2,40}?)(?:[?.!,]|$)/i,
    /([^\s,?.!][^\n,?.!]{1,35}?)\s+(?:nundi|నుండి)\s+([^\n,?.!]{2,35}?)(?:\s+(?:varaku|వరకు|ki|కి|bussu|bus|బస్సు|route|fare|eppudu))?(?:[?.!,]|$)/i,
    /([^\s,?.!][^\n,?.!]{1,35}?)\s+(?:se|से)\s+([^\n,?.!]{2,35}?)(?:\s+(?:tak|तक|ke liye|के लिए|bas|bus|बस|route|kiraya|kab))?(?:[?.!,]|$)/i,
    /\b([a-zA-Z][a-zA-Z\s.]{1,30}?)\s+(?:to|->|–|-)\s+([a-zA-Z][a-zA-Z\s.]{1,30}?)(?:[?.!,]|$|\s+(?:bus|buses|route|fare|time|timings|schedule|eta|ki|ke))/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && isPlausiblePlacePhrase(match[1]) && isPlausiblePlacePhrase(match[2])) {
      const from = resolvePlaceAliasOrRaw(match[1]);
      const to = resolvePlaceAliasOrRaw(match[2]);
      if (from && to && normalizeText(from) !== normalizeText(to)) {
        return { from, to, explicitPair: true };
      }
    }
  }

  // 3. Single directional cue ("from X", "to Y", or 1 known place)
  if (placesFound.length === 1) {
    const onlyPlace = placesFound[0].canonical;
    const escaped = placesFound[0].matched.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isExplicitFrom = new RegExp(`(?:\\bfrom\\s+${escaped}|${escaped}\\s+(?:nundi|నుండి|se|से)\\b)`, 'i').test(text);
    const isExplicitTo = new RegExp(`(?:\\bto\\s+${escaped}|${escaped}\\s+(?:varaku|వరకు|tak|तक)\\b)`, 'i').test(text);
    if (isExplicitFrom && !isExplicitTo) {
      return { from: onlyPlace, to: '', explicitPair: false };
    }
    if (isExplicitTo && !isExplicitFrom) {
      return { from: '', to: onlyPlace, explicitPair: false };
    }
    return { singlePlace: onlyPlace, from: '', to: '', explicitPair: false };
  }

  const fromOnly = text.match(/\bfrom\s+([a-zA-Z\s.]{2,35})/i);
  if (fromOnly && isPlausiblePlacePhrase(fromOnly[1])) {
    return { from: resolvePlaceAliasOrRaw(fromOnly[1]), to: '', explicitPair: false };
  }

  return null;
}

function resolveLanguageWithHistory(message, explicitLang, history = []) {
  const primary = detectLanguage(message, explicitLang);
  if (explicitLang && explicitLang !== 'auto') return primary;
  if (primary.language !== 'en') return primary;

  // Carry over language for short follow-ups like "Paderu" or "Express"
  const wordCount = String(message ?? '').trim().split(/\s+/).filter(Boolean).length;
  if (wordCount <= 3 && Array.isArray(history) && history.length > 0) {
    const lastUserTurn = [...history].reverse().find((item) => item.role === 'user');
    if (lastUserTurn?.text) {
      const prior = detectLanguage(lastUserTurn.text, 'auto');
      if (prior.language !== 'en') return prior;
    }
  }
  return primary;
}

function findMatchingBus(text, buses = [], context = {}) {
  const lower = normalizeText(text);
  const direct = buses.find((bus) => {
    const num = normalizeText(bus.busNumber);
    const reg = normalizeText(bus.registrationNumber);
    const svc = normalizeText(bus.serviceNumber);
    const id = normalizeText(bus._id);
    return (num && lower.includes(num)) ||
      (reg && lower.includes(reg)) ||
      (svc && svc.length >= 3 && lower.includes(svc)) ||
      (id && lower.includes(id));
  });
  if (direct) return direct;

  if (context?.busId && /\b(this bus|that bus|it|bus|track|where|status|eta|delayed|late|breakdown)\b/i.test(lower)) {
    return buses.find((bus) => String(bus._id) === String(context.busId)) ?? null;
  }
  return null;
}

function findMatchingStop(text, stops = [], placeIndex = [], context = {}) {
  const lower = normalizeText(text);
  const direct = stops.find((stop) => {
    const nameLower = normalizeText(stop.name);
    const cityLower = normalizeText(stop.city);
    const codeLower = normalizeText(stop.code);
    return (nameLower.length >= 4 && lower.includes(nameLower)) ||
      (codeLower.length >= 4 && lower.includes(codeLower)) ||
      (cityLower.length >= 4 && lower.includes(cityLower));
  });
  if (direct) return direct;

  const matchedPlaces = extractMultilingualPlaces(text, placeIndex);
  for (const place of matchedPlaces) {
    const pNorm = normalizeText(place.canonical);
    const stop = stops.find(
      (s) => normalizeText(s.name) === pNorm || normalizeText(s.city) === pNorm || normalizeText(s.mandal) === pNorm,
    );
    if (stop) return stop;
  }

  if (context?.stopCode) {
    return stops.find((s) => s.code === context.stopCode) ?? null;
  }
  return null;
}

function classifyIntent(message, { context = {}, routePair, matchedBus, matchedStop }) {
  const lower = normalizeText(message);

  if (/\b(sos|emergency|accident|unsafe|harass|medical|danger|police|112|aapatkalin)\b|అత్యవసర|ప్రమాదం|आपातकालीन|दुर्घटना|खतरा/i.test(lower)) {
    return 'emergency_sos';
  }
  if (/\b(complaint|complain|grievance|rude|misbehave|overcharg|rash|refused|firyadu|shikayat|file a complaint|submit complaint)\b|ఫిర్యాదు|शिकायत/i.test(lower)) {
    return 'crew_complaint';
  }
  if (/\b(lost|left my|forgot|missing bag|missing item|lost luggage|lost property|marchipoyanu|pogottukunnanu|kho gaya|chhoot gaya)\b|మర్చిపోయాను|పోగొట్టుకున్నాను|खो गया|छूट गया/i.test(lower)) {
    return 'lost_luggage';
  }
  if (/\b(breakdown|broke down|broken down|stalled|puncture|engine fail|relief bus|paadaipoyindi|kharab)\b|పాడైపోయింది|खराब/i.test(lower)) {
    return 'breakdown';
  }
  if (/\b(missed|missed my bus|missed connection|miss ayyanu|chhoot gayi|alternative bus|next connecting)\b|మిస్|छूट गई/i.test(lower)) {
    return 'missed_connection';
  }
  if (/\b(payment failed|money deducted|refund|double debit|cancel ticket|cancellation|ticket not received|dabbulu|ob reference)\b|రిఫండ్|రద్దు|रिफंड|रद्द/i.test(lower)) {
    return 'ticket_payment';
  }
  if (/\b(not arrived|hasn't arrived|has not arrived|waiting for bus|where is my bus|where is the bus|where is|live location|track that bus|track bus|raaledu|raledu|aayi nahi|kahan hai|eppudu vastundi)\b|రాలేదు|ఎక్కడ ఉంది|नहीं आई|कहाँ है/i.test(lower)) {
    return 'bus_not_arrived';
  }
  if (/\b(confused|wrong bus|which stop|where to board|boarding point|directions to|how to reach|navigate to|ekkada ekkali|kahan se)\b|ఎక్కడ ఎక్కాలి|कहाँ से/i.test(lower)) {
    return 'route_confusion';
  }
  if (matchedBus && /\b(where|track|status|eta|location|delay|speed|next stop)\b/i.test(lower)) {
    return 'bus_not_arrived';
  }
  if (/\b(what|list|show|tell|explain|summary|all)\b.*\b(app|website|web|platform|system|features|details|everything|portals|pages)\b/i.test(lower)) {
    return 'app_overview_query';
  }
  if (/\b(how many|count|total|number of|list|show)\b.*\b(ticket|tickets|booking|bookings|reservation|reservations|pnr)\b/i.test(lower)) {
    return 'bookings_summary_query';
  }
  if (/\b(how many|count|total|number of|list)\b.*\b(staff|crew|driver|drivers|conductor|conductors|employees)\b/i.test(lower)) {
    return 'crew_staff_query';
  }
  if (routePair?.from && routePair?.to) {
    return 'route_lookup';
  }
  if (/\b(how many|count|total|number of|list|show)\b.*\b(bus|buses|fleet|vehicles)\b/i.test(lower)) {
    return 'fleet_inventory_query';
  }
  if (routePair?.singlePlace || (routePair && (routePair.from || routePair.to))) {
    if (context?.lastIntent === 'route_lookup' && (context?.from || context?.to)) {
      return 'route_lookup';
    }
    if (matchedStop && /\b(stop|station|enquiry|facilities|next bus|eta|directions)\b/i.test(lower)) {
      return 'stop_lookup';
    }
    return 'route_lookup';
  }
  if (matchedStop && /\b(stop|station|enquiry|facilities|next bus|eta|directions|bus|buses)\b/i.test(lower)) {
    return 'stop_lookup';
  }
  if (/\b(alternative|express|pallevelugu|ultra deluxe|super luxury|fare|distance)\b/i.test(lower) && context?.from && context?.to) {
    return 'route_lookup';
  }
  return 'knowledge_faq';
}

function localizedPrefix(langInfo, enText, teText, hiText) {
  if (langInfo.baseLanguage === 'te') return `${teText}\n${enText}`;
  if (langInfo.baseLanguage === 'hi') return `${hiText}\n${enText}`;
  return enText;
}

function formatGpsStatusTag(enrichedBus) {
  if (enrichedBus.trackingStatus === 'simulated') return 'SIMULATED GPS (demo feed — not live APSRTC)';
  if (enrichedBus.trackingStatus === 'live') return `${enrichedBus.gpsSource === 'crew-gps' ? 'CREW GPS' : 'OFFICIAL/AUTHORIZED GPS'} · LIVE`;
  if (enrichedBus.trackingStatus === 'aging') return `${enrichedBus.gpsSource} · AGING (${enrichedBus.gpsAgeSeconds}s old)`;
  if (enrichedBus.trackingStatus === 'stale') return `${enrichedBus.gpsSource} · STALE (${enrichedBus.gpsAgeSeconds}s old — not exact live location)`;
  return 'TRACKING UNAVAILABLE (no fresh GPS signal)';
}

function toBusCard(enrichedBus, route) {
  const coords = Number.isFinite(enrichedBus.location?.lat) && Number.isFinite(enrichedBus.location?.lng)
    ? { lat: Number(enrichedBus.location.lat.toFixed(5)), lng: Number(enrichedBus.location.lng.toFixed(5)) }
    : null;
  return {
    busId: enrichedBus._id,
    busNumber: enrichedBus.busNumber,
    registrationNumber: enrichedBus.registrationNumber || enrichedBus.busNumber,
    serviceNumber: enrichedBus.serviceNumber || '',
    routeCode: enrichedBus.routeId || route?.code || '',
    routeName: enrichedBus.routeName || route?.name || 'Unassigned',
    status: enrichedBus.status,
    speedKph: enrichedBus.speedKph ?? 0,
    location: coords,
    gpsSource: enrichedBus.gpsSource,
    gpsProvider: enrichedBus.gpsProvider || '',
    trackingStatus: enrichedBus.trackingStatus,
    lastGpsAt: enrichedBus.lastGpsAt || null,
    gpsAgeSeconds: enrichedBus.gpsAgeSeconds ?? null,
    gpsAccuracyMeters: enrichedBus.gpsAccuracyMeters ?? null,
    nextStop: enrichedBus.nextStop?.stopName ?? null,
    nextStopEtaMinutes: enrichedBus.nextStop?.etaMinutes ?? null,
    remainingKm: enrichedBus.remainingKm ?? null,
    etaMinutes: enrichedBus.etaMinutes ?? null,
    stopped: Boolean(enrichedBus.stopped),
    delayMinutes: enrichedBus.delayMinutes ?? 0,
    trackingPath: `/passenger/tracking?busId=${encodeURIComponent(enrichedBus._id)}`,
  };
}

function toJourneyCard(journey, from, to, roadOverride = null) {
  const firstSeg = journey.segments?.[0];
  const lastSeg = journey.segments?.at(-1);
  const transferLabel = journey.transferStop || (journey.transferStops?.length ? journey.transferStops.join(' → ') : null);
  const activeBus = journey.segments?.find((s) => s.activeBus)?.activeBus ?? null;
  const routeDistKm = journey.roadDistanceKm ??
    (journey.segments ?? []).reduce((sum, s) => sum + (Number.isFinite(s.distanceKm) ? s.distanceKm : 0), 0);

  return {
    from: firstSeg?.from || from,
    to: lastSeg?.to || to,
    routeCode: firstSeg?.routeCode || firstSeg?.route?.code || '',
    routeName: firstSeg?.routeName || firstSeg?.route?.name || '',
    transferCount: journey.transferCount ?? Math.max(0, (journey.segments?.length ?? 1) - 1),
    transferStop: transferLabel,
    transferWaitMins: journey.transferWaitMins ?? null,
    waitBasis: journey.waitBasis || (transferLabel ? 'indicative-buffer' : null),
    durationMins: roadOverride?.durationMins ?? journey.durationMins,
    roadDistanceKm: roadOverride?.distanceKm ?? (routeDistKm > 0 ? Math.round(routeDistKm * 10) / 10 : null),
    distanceSource: roadOverride?.distanceSource || journey.distanceSource || firstSeg?.distanceSource || 'corridor-polyline',
    indicativeFareInr: journey.indicativeFareInr ?? firstSeg?.indicativeFareInr ?? null,
    activeBus: activeBus ? {
      busId: activeBus.busId,
      busNumber: activeBus.busNumber,
      gpsSource: activeBus.gpsSource,
      trackingStatus: activeBus.trackingStatus ?? (activeBus.gpsSource === 'simulated' ? 'simulated' : 'live'),
      etaMinutes: activeBus.etaMinutes ?? null,
    } : null,
    plannerPath: `/passenger/routes?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  };
}

function buildMapPreview({ title, stops = [], buses = [], routes = [], roadPath = [] } = {}) {
  const validStops = stops
    .filter((s) => Number.isFinite(s?.location?.lat) && Number.isFinite(s?.location?.lng))
    .slice(0, 14)
    .map((s) => ({
      _id: s._id,
      code: s.code,
      name: s.name,
      city: s.city,
      location: s.location,
      routeCodes: s.routeCodes ?? [],
    }));

  const validBuses = buses
    .filter((b) => Number.isFinite(b?.location?.lat) && Number.isFinite(b?.location?.lng))
    .slice(0, 6);

  const polylines = [];
  if (Array.isArray(roadPath) && roadPath.length >= 2) {
    polylines.push({
      id: 'google-road-preview',
      positions: roadPath,
      color: '#0d9584',
      weight: 4,
      opacity: 0.9,
      label: 'Road route preview',
    });
  } else {
    for (const route of routes.slice(0, 2)) {
      const pts = Array.isArray(route?.roadPath) && route.roadPath.length >= 2 ? route.roadPath : route?.path;
      if (Array.isArray(pts) && pts.length >= 2) {
        polylines.push({
          id: `route-${route.code}`,
          positions: pts,
          color: polylines.length === 0 ? '#0d9584' : '#4f77bc',
          weight: 4,
          opacity: 0.85,
          dashArray: polylines.length === 0 ? undefined : '6 6',
          label: route.name,
        });
      }
    }
  }

  if (!validStops.length && !validBuses.length && !polylines.length) return null;

  const anchor = validBuses[0]?.location ?? validStops[0]?.location ?? polylines[0]?.positions?.[0] ?? null;
  return {
    title: title || 'Route & Live Bus Preview',
    center: anchor ? [anchor.lat, anchor.lng] : [17.85, 82.85],
    stops: validStops,
    buses: validBuses,
    polylines,
  };
}

export async function generateGroundedChatReply({
  message,
  language = 'auto',
  history = [],
  context = {},
} = {}) {
  const cleanMessage = String(message ?? '').trim();
  const langInfo = resolveLanguageWithHistory(cleanMessage, language, history);

  const [routes, stops, buses, trips, incidents, depots, crewList, bookingsList, complaintsList, sosList, dbKnowledge] = await Promise.all([
    listRecords('routes'),
    listRecords('stops'),
    listRecords('buses'),
    listRecords('trips'),
    listRecords('incidents'),
    listRecords('depots').catch(() => []),
    listRecords('crew').catch(() => []),
    listRecords('bookings').catch(() => []),
    listRecords('complaints').catch(() => []),
    listRecords('sosAlerts').catch(() => []),
    listRecords('knowledgeDocs').catch(() => []),
  ]);

  const placeIndex = buildMultilingualPlaceIndex(stops, routes);
  const extractedPlaces = extractRoutePairFromText(cleanMessage, placeIndex);
  const busTypeFilter = extractBusTypeFilter(cleanMessage, context.busType);

  // Merge multi-turn origin/destination without overriding explicit new pairs
  let effectiveFrom = '';
  let effectiveTo = '';
  if (extractedPlaces?.explicitPair) {
    effectiveFrom = extractedPlaces.from;
    effectiveTo = extractedPlaces.to;
  } else if (extractedPlaces?.from && !extractedPlaces.to) {
    effectiveFrom = extractedPlaces.from;
    effectiveTo = context.to && normalizeText(context.to) !== normalizeText(effectiveFrom) ? context.to : '';
  } else if (extractedPlaces?.to && !extractedPlaces.from) {
    effectiveTo = extractedPlaces.to;
    effectiveFrom = context.from && normalizeText(context.from) !== normalizeText(effectiveTo) ? context.from : '';
  } else if (extractedPlaces?.singlePlace) {
    if (context.lastIntent === 'route_lookup' && context.from && !context.to && normalizeText(context.from) !== normalizeText(extractedPlaces.singlePlace)) {
      effectiveFrom = context.from;
      effectiveTo = extractedPlaces.singlePlace;
    } else if (context.lastIntent === 'route_lookup' && context.to && !context.from && normalizeText(context.to) !== normalizeText(extractedPlaces.singlePlace)) {
      effectiveFrom = extractedPlaces.singlePlace;
      effectiveTo = context.to;
    } else {
      effectiveTo = extractedPlaces.singlePlace;
    }
  } else if (context.from && context.to) {
    effectiveFrom = context.from;
    effectiveTo = context.to;
  }

  const matchedBus = findMatchingBus(cleanMessage, buses, context);
  const matchedStop = findMatchingStop(cleanMessage, stops, placeIndex, context);

  const routePairForClassifier = effectiveFrom && effectiveTo
    ? { from: effectiveFrom, to: effectiveTo }
    : extractedPlaces;

  const intent = classifyIntent(cleanMessage, {
    context,
    routePair: routePairForClassifier,
    matchedBus,
    matchedStop,
  });

  const citations = [];
  const suggestedActions = [];
  const clarifyingQuestions = [];
  const replyParts = [];
  const busCards = [];
  const journeyCards = [];
  let previewStops = [];
  let previewRoutes = [];
  let previewRoadPath = [];
  let troubleshootingStep = null;
  let unverifiedScheduleTriggered = asksForUnverifiedSchedule(cleanMessage);

  // Helper to enrich a bus with its route & trip
  const enrichBusWithContext = (bus) => {
    const route = routes.find((r) => r.code === bus.routeId) ?? null;
    const trip = trips.find((t) => String(t.busId) === String(bus._id) && ['in_progress', 'delayed', 'boarding', 'scheduled'].includes(t.status)) ?? null;
    return { enriched: enrichBusTelemetry(bus, { route, trip, stops }), route, trip };
  };

  // Helper to run journey + Google Road Route enrichment via journey.service.js
  const evaluateJourneys = async (from, to) => {
    const searchFn = journeyService.searchJourneysWithRoadRouting ?? journeyService.searchJourneys;
    const result = await searchFn({
      routes,
      buses,
      stops,
      trips,
      from,
      to,
      busType: busTypeFilter,
      maxTransfers: 2,
    });
    const direct = result.direct ?? [];
    const alternatives = result.alternatives ?? [];
    const hubConnections = result.hubConnections ?? [];
    const primaryRoad = result.roadAlternatives?.[0] ?? null;
    if (primaryRoad?.path?.length >= 2) {
      previewRoadPath = primaryRoad.path;
    }

    const roadEstimate = primaryRoad
      ? {
          available: true,
          distanceKm: primaryRoad.distanceKm,
          durationMins: primaryRoad.durationMins,
          distanceSource: primaryRoad.distanceSource || 'google-routes',
          path: primaryRoad.path,
        }
      : null;

    return { result, direct, alternatives, hubConnections, roadEstimate };
  };

  // ==================== WORKFLOW HANDLERS ====================

  if (intent === 'emergency_sos') {
    const involvesPaderu = normalizeText(cleanMessage).includes('paderu') ||
      normalizeText(effectiveFrom).includes('paderu') ||
      normalizeText(effectiveTo).includes('paderu');

    replyParts.push(localizedPrefix(
      langInfo,
      'EMERGENCY SAFETY GUIDANCE: Call National Emergency 112 and APSRTC 24/7 Helpline 149 or 0866-2570005 immediately.' +
        (involvesPaderu ? ` Paderu Depot contacts: Enquiry ${paderuDepot.enquiryPhones.join(' / ')}, Depot Manager ${paderuDepot.managerPhone}.` : '') +
        ' IMPORTANT: This chat does NOT dispatch an SOS alert automatically — open Emergency SOS below and submit the SOS alert form to share your location with operations.',
      'అత్యవసర సహాయం: వెంటనే 112 (పోలీస్/ఎమర్జెన్సీ) లేదా APSRTC 24/7 హెల్ప్‌లైన్ 149 / 0866-2570005 కు కాల్ చేయండి. గమనిక: ఈ చాట్ ద్వారా SOS స్వయంచాలకంగా పంపబడదు — క్రింది SOS బటన్ ద్వారా పంపండి.',
      'आपातकालीन सहायता: तुरंत 112 या APSRTC 24/7 हेल्पलाइन 149 / 0866-2570005 पर कॉल करें। नोट: यह चैट अपने-आप SOS अलर्ट नहीं भेजती — नीचे दिए SOS पेज पर जाकर अलर्ट सबमिट करें।',
    ));

    troubleshootingStep = {
      workflow: 'emergency_sos',
      stepTitle: 'Immediate Emergency Escalation',
      submitted: false,
      steps: [
        'Dial 112 for police/medical emergency or 149 / 0866-2570005 for APSRTC 24/7 control room.',
        'Move to a safe, lit location if your bus has stopped on a ghat or highway section.',
        'Open the Emergency SOS screen below and tap Send SOS Alert to transmit your location.',
      ],
    };
    citations.push({
      title: 'APSRTC Emergency SOS & 24/7 Helpline (149 / 112)',
      source: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      url: verifiedOfficialLinks.apsrtcHome,
    });
    suggestedActions.push(
      { label: 'Open Emergency SOS', path: '/passenger/assistance?tab=sos' },
      { label: 'Follow Journey SOS', path: '/passenger/follow-journey' },
    );
  } else if (intent === 'crew_complaint') {
    const busQuery = matchedBus ? `&bus=${encodeURIComponent(matchedBus.busNumber)}` : '';
    const routeQuery = (matchedBus?.routeId || context.routeCode) ? `&route=${encodeURIComponent(matchedBus?.routeId || context.routeCode)}` : '';

    replyParts.push(localizedPrefix(
      langInfo,
      'CREW / SERVICE COMPLAINT WORKFLOW: Important truthfulness notice — I have NOT submitted any complaint on your behalf (no complaint reference ID has been created). To file a complaint:\n' +
        '1. Note the Bus Registration / Service Number, Route, Date/Time, and issue category (staff behavior, overcharging, delay, cleanliness, or safety).\n' +
        '2. Official APSRTC Grievance Channels: Call 24/7 Helpline 149 or 0866-2570005, email customercare@apsrtconline.in, or file via apsrtc.ap.gov.in.\n' +
        '3. In Smart Track: Use the Complaints page below to submit and track a local demonstration grievance.',
      'ఫిర్యాదు నమోదు విధానం: ముఖ్య గమనిక — ఈ చాట్ మీ తరఫున ఎటువంటి ఫిర్యాదును ఇంకా నమోదు చేయలేదు. దయచేసి 149 / 0866-2570005 కు కాల్ చేయండి లేదా క్రింది Complaints పేజీలో వివరాలు నమోదు చేయండి.',
      'शिकायत दर्ज करने की प्रक्रिया: महत्वपूर्ण सूचना — इस चैट ने आपकी ओर से कोई शिकायत दर्ज नहीं की है (कोई रेफरेंस नंबर नहीं बना है)। कृपया 149 / 0866-2570005 पर कॉल करें या नीचे दिए Complaints पेज पर शिकायत दर्ज करें।',
    ));

    troubleshootingStep = {
      workflow: 'crew_complaint',
      stepTitle: 'Complaint Filing Checklist (Not Submitted via Chat)',
      submitted: false,
      steps: [
        'Collect bus number / service number, route code, boarding stop, and journey date/time.',
        'Open the Complaints form (/passenger/complaints) to submit locally, or call 149 / email customercare@apsrtconline.in for official APSRTC redressal.',
        'Save your complaint reference number to track status updates.',
      ],
    };

    if (!matchedBus && !context.routeCode) {
      clarifyingQuestions.push(
        { label: 'Specify bus / route number', prompt: 'My complaint is about bus route ' },
        { label: 'Overcharging / fare issue', prompt: 'I was overcharged on a Paderu route. How do I escalate?' },
      );
    }

    citations.push({
      title: 'APSRTC Central Complaint Cell & Grievance Policy',
      source: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      url: verifiedOfficialLinks.apsrtcHome,
    });
    suggestedActions.push(
      { label: 'Open Complaints Form', path: `/passenger/complaints?source=ai${busQuery}${routeQuery}` },
      { label: 'Station & Depot Contacts', path: '/passenger/station-guide' },
    );
  } else if (intent === 'lost_luggage') {
    const enquiryTip = matchedStop?.enquiryPhone
      ? `${matchedStop.name} Enquiry: ${matchedStop.enquiryPhone}.`
      : `Paderu Enquiry: ${paderuDepot.enquiryPhones.join(' / ')}; Visakhapatnam Enquiry: 0891-2588170 / 9959225602.`;

    replyParts.push(localizedPrefix(
      langInfo,
      `LOST LUGGAGE / ITEM RECOVERY STEPS (Note: no lost-property ticket has been auto-filed by chat):\n` +
        `1. Immediately call APSRTC 24/7 Helpline 149 or 0866-2570005.\n` +
        `2. Contact the Station Manager / Enquiry Counter where the trip started or terminated (${enquiryTip}).\n` +
        `3. Keep your Bus/Route Number, travel date/time, ticket/PNR, seat number, and item description ready.\n` +
        `4. Log a local demonstration Lost & Found entry on Journey Assistance below.`,
      'బస్సులో సామాను మర్చిపోతే: (1) వెంటనే 149 లేదా 0866-2570005 కు కాల్ చేయండి. (2) ప్రారంభ/గమ్య బస్ స్టేషన్ ఎంక్వైరీ కౌంటర్ (పాడేరు: 9491016325) ను సంప్రదించండి. (3) బస్సు నంబర్, సమయం మరియు వస్తువు వివరాలు సిద్ధంగా ఉంచండి.',
      'सामान छूट जाने पर: (1) तुरंत 149 या 0866-2570005 पर कॉल करें। (2) बस स्टेशन के पूछताछ काउंटर (पाडेरू: 9491016325) से संपर्क करें। (3) बस नंबर, समय, टिकट/PNR और सामान का विवरण तैयार रखें।',
    ));

    troubleshootingStep = {
      workflow: 'lost_luggage',
      stepTitle: 'Lost Item Recovery Steps',
      submitted: false,
      steps: [
        'Call 149 / 0866-2570005 immediately with bus/route details.',
        `Contact depot/station enquiry (${enquiryTip}).`,
        'Submit a Lost Property report in Journey Assistance (/passenger/assistance?tab=lost).',
      ],
    };

    if (!matchedBus && !effectiveFrom && !effectiveTo) {
      clarifyingQuestions.push(
        { label: 'Share route (e.g. Paderu to Vizag)', prompt: 'I left my bag on the Paderu to Visakhapatnam bus.' },
        { label: 'Check station enquiry numbers', prompt: 'Show Paderu and Visakhapatnam station enquiry phone numbers.' },
      );
    }

    citations.push({
      title: 'APSRTC Lost & Found Recovery Procedure',
      source: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      url: verifiedOfficialLinks.apsrtcHome,
    });
    suggestedActions.push(
      { label: 'Report Lost Property', path: '/passenger/assistance?tab=lost' },
      { label: 'Depot Enquiry Directory', path: '/passenger/station-guide' },
    );
  } else if (intent === 'breakdown') {
    let breakdownDetail = '';
    if (matchedBus) {
      const { enriched, route } = enrichBusWithContext(matchedBus);
      busCards.push(toBusCard(enriched, route));
      if (route) previewRoutes.push(route);
      breakdownDetail = `Checked ${enriched.busNumber} (${enriched.routeCode}): status "${enriched.status}", speed ${enriched.speedKph} km/h (${formatGpsStatusTag(enriched)}). `;
      citations.push({
        title: `Vehicle Telemetry · ${enriched.busNumber}`,
        source: enriched.trackingStatus === 'simulated' ? 'Smart Track Demo Fleet Feed' : 'Vehicle GPS Feed',
        verified: enriched.isOfficialGps,
      });
    }

    let altMsg = '';
    if (effectiveFrom && effectiveTo) {
      const { direct, alternatives, hubConnections, roadEstimate } = await evaluateJourneys(effectiveFrom, effectiveTo);
      const combined = [...direct, ...alternatives, ...hubConnections].slice(0, 3);
      for (const item of combined) {
        journeyCards.push(toJourneyCard(item, effectiveFrom, effectiveTo, roadEstimate));
        for (const seg of item.segments ?? []) {
          if (seg.route) previewRoutes.push(seg.route);
        }
      }
      if (combined.length > 0) {
        altMsg = ` Passing/alternative corridors between ${effectiveFrom} and ${effectiveTo}: ${combined.map((j) => j.segments.map((s) => s.routeCode).join(' + ')).join(', ')}.`;
      }
    }

    replyParts.push(localizedPrefix(
      langInfo,
      `${breakdownDetail}BUS BREAKDOWN ASSISTANCE:\n` +
        `1. Stay in a safe area clear of traffic (especially on ghat hairpin bends).\n` +
        `2. Ask the conductor/driver if a relief bus has been requested, and verify with APSRTC 24/7 Helpline 149 / 0866-2570005 or Paderu Enquiry ${paderuDepot.enquiryPhones.join(' / ')}.\n` +
        `3. Use Search Routes below to check passing or parallel corridors.${altMsg}`,
      'బస్సు పాడైతే: దయచేసి రోడ్డు పక్కన సురక్షితంగా ఉండండి. ప్రత్యామ్నాయ బస్సు కోసం కండక్టర్ లేదా 149 / 0866-2570005 (పాడేరు: 9491016325) కు సంప్రదించండి.',
      'बस खराब होने पर: कृपया सड़क किनारे सुरक्षित स्थान पर रहें। दूसरी बस के लिए कंडक्टर या 149 / 0866-2570005 (पाडेरू: 9491016325) पर संपर्क करें।',
    ));

    troubleshootingStep = {
      workflow: 'breakdown',
      stepTitle: 'Stranded / Breakdown Relief Guide',
      steps: [
        'Wait in a safe roadside area away from curves/traffic.',
        'Confirm relief bus dispatch with crew or helpline 149 / depot enquiry.',
        'Check passing corridors or transfer hubs on Search Routes.',
      ],
    };

    if (!effectiveFrom || !effectiveTo) {
      clarifyingQuestions.push(
        { label: 'Find passing buses (share origin & destination)', prompt: 'My bus broke down between Paderu and Visakhapatnam. What are alternative corridors?' },
      );
    }

    citations.push({
      title: 'APSRTC Breakdown & Ghat Relief Guidance',
      source: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      url: verifiedOfficialLinks.apsrtcHome,
    });
    suggestedActions.push(
      { label: 'Find Alternative Routes', path: effectiveFrom && effectiveTo ? `/passenger/routes?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}` : '/passenger/routes' },
      { label: 'Request Assistance / SOS', path: '/passenger/assistance' },
    );
  } else if (intent === 'missed_connection') {
    if (!effectiveFrom || !effectiveTo) {
      replyParts.push(localizedPrefix(
        langInfo,
        'MISSED CONNECTION HELPER: Tell me where you currently are (for example Visakhapatnam, Narsipatnam, or Paderu) and your final destination so I can find direct or connecting corridors and hub enquiry numbers.',
        'మీరు ప్రస్తుతం ఏ స్టాప్‌లో ఉన్నారు మరియు ఎక్కడికి వెళ్లాలి అని చెప్పండి — తదుపరి కనెక్టింగ్ బస్సు మార్గాలు చూపిస్తాను.',
        'कृपया बताएं कि आप अभी किस स्टेशन पर हैं और कहाँ जाना चाहते हैं — मैं अगली कनेक्टिंग बस के विकल्प दिखाऊंगा।',
      ));
      clarifyingQuestions.push(
        { label: 'Paderu → Visakhapatnam alternatives', prompt: 'I missed my bus from Paderu to Visakhapatnam' },
        { label: 'Visakhapatnam → Vijayawada connection', prompt: 'I missed my connection from Visakhapatnam to Vijayawada' },
        { label: 'Paderu → Guntur via hub', prompt: 'I missed my bus from Paderu to Guntur' },
      );
    } else {
      const { direct, alternatives, hubConnections, roadEstimate } = await evaluateJourneys(effectiveFrom, effectiveTo);
      const options = [...direct, ...alternatives, ...hubConnections].slice(0, 4);

      if (options.length > 0) {
        for (const opt of options) {
          journeyCards.push(toJourneyCard(opt, effectiveFrom, effectiveTo, roadEstimate));
          for (const seg of opt.segments ?? []) {
            if (seg.route) previewRoutes.push(seg.route);
            if (seg.activeBus) {
              const busObj = buses.find((b) => String(b._id) === String(seg.activeBus.busId));
              if (busObj) busCards.push(toBusCard(enrichBusWithContext(busObj).enriched, seg.route));
            }
          }
        }
        const summaryLines = journeyCards.slice(0, 3).map((jc, i) =>
          `${i + 1}. ${jc.routeName || `${jc.from} → ${jc.to}`} (${jc.transferCount === 0 ? 'Direct' : `${jc.transferCount} transfer via ${jc.transferStop}`}) · ` +
          `${jc.roadDistanceKm ? `${jc.roadDistanceKm} km (${jc.distanceSource})` : 'distance unverified'} · ~${jc.durationMins} min` +
          `${jc.transferWaitMins ? ` (incl. ~${jc.transferWaitMins} min ${jc.waitBasis} wait)` : ''}`,
        );
        replyParts.push(localizedPrefix(
          langInfo,
          `MISSED CONNECTION OPTIONS (${effectiveFrom} → ${effectiveTo}):\n${summaryLines.join('\n')}\nConfirm the next confirmed departure time at the station enquiry counter (149 / Paderu: 9491016325 / Visakhapatnam: 0891-2588170) or apsrtconline.in.`,
          `${effectiveFrom} నుండి ${effectiveTo} వరకు ప్రత్యామ్నాయ మార్గాలు క్రింద ఉన్నాయి. ఖచ్చితమైన తదుపరి సమయాల కోసం స్టేషన్ ఎంక్వైరీ (149) లేదా apsrtconline.in చూడండి.`,
          `${effectiveFrom} से ${effectiveTo} के लिए वैकल्पिक और कनेक्टिंग रूट नीचे दिए गए हैं। सही समय के लिए स्टेशन पूछताछ (149) या apsrtconline.in देखें।`,
        ));
      } else {
        replyParts.push(
          `No verified direct or connecting corridor between "${effectiveFrom}" and "${effectiveTo}" exists in the current dataset. Please check apsrtconline.in or call 149 / 0866-2570005 for next departures.`,
        );
      }

      troubleshootingStep = {
        workflow: 'missed_connection',
        stepTitle: `Re-routing from ${effectiveFrom} to ${effectiveTo}`,
        steps: [
          'Check direct or 1–2 transfer hub options below (e.g. via Visakhapatnam or Narsipatnam).',
          'Confirm next departure slot at station enquiry or apsrtconline.in before boarding.',
        ],
      };
      suggestedActions.push(
        { label: `Open ${effectiveFrom} → ${effectiveTo} Planner`, path: `/passenger/routes?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}` },
        { label: 'Station Enquiry Contacts', path: '/passenger/station-guide' },
      );
    }
    citations.push({
      title: 'APSRTC Connecting Hubs & Re-routing Guidance',
      source: verifiedOfficialLinks.apsrtcOnline,
      verified: true,
      url: verifiedOfficialLinks.apsrtcOnline,
    });
  } else if (intent === 'ticket_payment') {
    replyParts.push(localizedPrefix(
      langInfo,
      'TICKET BOOKING, PAYMENT & REFUND GUIDANCE:\n' +
        '• Official APSRTC OPRS Tickets: Book, cancel, or check refunds only on https://www.apsrtconline.in/ or WhatsApp 95523 00009. If payment was deducted without a ticket or a refund exceeds 14 days, email online.support@apsrtconline.in or call 149 / 0866-2570005 with your OB/Transaction ID.\n' +
        '• Smart Track Demo Reservations (/passenger/reservations): Local demonstration walkthrough only — no real money is charged and no official APSRTC ticket is issued.',
      'టికెట్ బుకింగ్ మరియు రీఫండ్ సహాయం: అధికారిక APSRTC టికెట్లు, రద్దు మరియు రీఫండ్ కోసం apsrtconline.in లేదా WhatsApp 95523 00009 / 149 ని సంప్రదించండి. ఈ యాప్‌లో ఉన్న Reservations కేవలం డెమో మాత్రమే.',
      'टिकट बुकिंग और रिफंड सहायता: आधिकारिक APSRTC टिकट, रद्दीकरण और रिफंड के लिए केवल apsrtconline.in या WhatsApp 95523 00009 / 149 पर संपर्क करें। इस ऐप में Reservations केवल डेमो के लिए है।',
    ));
    troubleshootingStep = {
      workflow: 'ticket_payment',
      stepTitle: 'Official OPRS vs Demo Reservation Check',
      steps: [
        'For real failed payments/refunds: keep your OB/transaction reference and contact online.support@apsrtconline.in or 149.',
        'For local prototype seat-map preview: visit Reservations (/passenger/reservations).',
      ],
    };
    citations.push({
      title: 'APSRTC OPRS Booking, Cancellation & Refund Policy',
      source: verifiedOfficialLinks.apsrtcOnline,
      verified: true,
      url: verifiedOfficialLinks.apsrtcOnline,
    });
    suggestedActions.push(
      { label: 'Open Demo Reservations', path: '/passenger/reservations' },
      { label: 'Open Journey Assistance', path: '/passenger/assistance' },
    );
  } else if (intent === 'bus_not_arrived') {
    let targetBuses = [];
    let targetRoutes = [];

    if (matchedBus) {
      targetBuses = [matchedBus];
    } else if (effectiveFrom && effectiveTo) {
      const { direct } = await evaluateJourneys(effectiveFrom, effectiveTo);
      for (const j of direct) {
        for (const seg of j.segments ?? []) {
          if (seg.route) targetRoutes.push(seg.route);
        }
      }
      const routeCodes = new Set(targetRoutes.map((r) => r.code));
      targetBuses = buses.filter((b) => routeCodes.has(b.routeId));
    } else if (matchedStop) {
      const stopCodes = new Set(matchedStop.routeCodes ?? []);
      targetRoutes = routes.filter((r) => stopCodes.has(r.code));
      targetBuses = buses.filter((b) => stopCodes.has(b.routeId));
      previewStops.push(matchedStop);
    } else if (context.routeCode) {
      const r = routes.find((item) => item.code === context.routeCode);
      if (r) targetRoutes.push(r);
      targetBuses = buses.filter((b) => b.routeId === context.routeCode);
    }

    if (targetBuses.length > 0) {
      for (const bus of targetBuses.slice(0, 3)) {
        const { enriched, route, trip } = enrichBusWithContext(bus);
        if (route) previewRoutes.push(route);
        busCards.push(toBusCard(enriched, route));

        const coordsStr = Number.isFinite(enriched.location?.lat) && Number.isFinite(enriched.location?.lng)
          ? `${enriched.location.lat.toFixed(4)}, ${enriched.location.lng.toFixed(4)}`
          : 'coordinates unavailable';
        const freshnessNote = formatGpsStatusTag(enriched);
        const etaPart = enriched.trackingStatus === 'unavailable'
          ? 'Live ETA unavailable due to expired/missing GPS signal.'
          : enriched.stopped
            ? 'Vehicle currently stopped/halted (0 km/h).'
            : enriched.etaMinutes != null
              ? `Estimated ~${enriched.etaMinutes} min remaining (${enriched.remainingKm ?? '—'} km on route polyline)`
              : 'ETA unavailable';
        const nextStopPart = enriched.nextStop
          ? ` Next stop: ${enriched.nextStop.stopName}${enriched.nextStop.etaMinutes != null ? ` (~${enriched.nextStop.etaMinutes} min)` : ''}.`
          : '';
        const delayPart = trip?.delayMinutes
          ? ` Reported delay: +${trip.delayMinutes} min${trip.delayReason ? ` (${trip.delayReason})` : ''}.`
          : '';

        replyParts.push(
          `Bus ${enriched.busNumber}${enriched.serviceNumber ? ` (Service ${enriched.serviceNumber})` : ''} on ${enriched.routeCode} (${enriched.routeName}): ` +
            `[${freshnessNote}] · Status: ${enriched.status}, Speed: ${enriched.speedKph} km/h, Position: ${coordsStr}. ${etaPart}.${nextStopPart}${delayPart}`,
        );
        citations.push({
          title: `Bus Tracking · ${enriched.busNumber}`,
          source: enriched.trackingStatus === 'simulated' ? 'Simulated GPS Demo Feed' : 'Vehicle GPS Tracking Feed',
          verified: enriched.isOfficialGps && enriched.trackingFreshness?.isReliablePosition,
        });
      }

      if (effectiveFrom && effectiveTo && isServerGoogleMapsEnabled()) {
        const { roadEstimate } = await evaluateJourneys(effectiveFrom, effectiveTo);
        if (roadEstimate?.available) {
          replyParts.push(
            `Google Routes road distance (${effectiveFrom} → ${effectiveTo}): ${roadEstimate.distanceKm} km, ~${roadEstimate.durationMins} min (source: ${roadEstimate.distanceSource}).`,
          );
        }
      }

      suggestedActions.push(
        { label: `Track ${busCards[0].busNumber} Live`, path: busCards[0].trackingPath },
        { label: 'View Station Enquiry', path: '/passenger/station-guide' },
      );
    } else if (matchedStop) {
      const nextEtas = buses
        .filter((b) => ['active', 'delayed'].includes(b.status) && matchedStop.routeCodes?.includes(b.routeId))
        .flatMap((bus) => {
          const route = routes.find((r) => r.code === bus.routeId);
          if (!route) return [];
          const trip = trips.find((t) => t.busId === bus._id && ['in_progress', 'delayed'].includes(t.status));
          return estimateStopEtas({ bus, route, stops, delayMinutes: trip?.delayMinutes ?? 0 })
            .filter((item) => item.stopId === matchedStop._id)
            .map((item) => ({ ...item, busNumber: bus.busNumber, routeCode: route.code }));
        })
        .sort((a, b) => (a.etaMinutes ?? 9999) - (b.etaMinutes ?? 9999));

      replyParts.push(
        `No active bus matched directly on that query at ${matchedStop.name} (${matchedStop.code}). ` +
          (nextEtas.length ? `Approaching sample buses: ${nextEtas.slice(0, 3).map((e) => `${e.busNumber} (${e.routeCode}, ~${e.etaMinutes} min)`).join(', ')}. ` : '') +
          `Confirm departures with ${matchedStop.enquiryPhone || 'APSRTC Helpline 149 / 0866-2570005'}.`,
      );
      suggestedActions.push({ label: `Explore ${matchedStop.city} Stops`, path: `/passenger/stops?q=${encodeURIComponent(matchedStop.city || matchedStop.name)}` });
    } else {
      replyParts.push(localizedPrefix(
        langInfo,
        'BUS DELAY / NOT ARRIVED CHECK: Please share your Bus Registration/Service Number, Route (e.g. Paderu to Visakhapatnam), or Boarding Stop so I can check live/simulated GPS status and next approaching buses. Meanwhile, you can verify live dispatch via 149 or Paderu Enquiry (9491016325).',
        'మీ బస్సు నంబర్, రూట్ (ఉదా. పాడేరు నుండి విశాఖపట్నం), లేదా మీరు వేచి ఉన్న స్టాప్ పేరు చెప్పండి — లైవ్/డెమో GPS స్థితి చూపిస్తాను.',
        'कृपया अपना बस नंबर, रूट (जैसे पाडेरू से विशाखापत्तनम), या स्टॉप का नाम बताएं ताकि मैं लाइव/डेमो GPS स्थिति देख सकूं।',
      ));
      clarifyingQuestions.push(
        { label: 'Where is Paderu → Visakhapatnam bus?', prompt: 'Where is my Paderu to Visakhapatnam bus?' },
        { label: 'Check Vijayawada → Guntur bus', prompt: 'Where is my Vijayawada to Guntur bus?' },
        { label: 'Check simulated bus DEMO PDR 101', prompt: 'Where is DEMO PDR 101 right now?' },
      );
    }

    troubleshootingStep = {
      workflow: 'bus_not_arrived',
      stepTitle: 'Live / Simulated Bus Arrival Check',
      steps: [
        'Inspect GPS freshness badge (Official LIVE vs SIMULATED DEMO vs STALE/UNAVAILABLE).',
        'If GPS is unavailable or delayed >15 min, call depot enquiry (149 / Paderu 9491016325).',
        'Open Live Bus Tracking to watch stop-by-stop progress.',
      ],
    };
  } else if (intent === 'route_confusion') {
    const isVizag = /visakhapatnam|vizag|vsk/i.test(cleanMessage);
    const stopForDirs = matchedStop ?? stops.find((s) => isVizag && s.code === 'VSK-RTC') ?? null;
    if (stopForDirs) {
      previewStops.push(stopForDirs);
      const dirUrl = buildGoogleMapsDirectionsUrl({ destination: stopForDirs.location ?? stopForDirs.name, travelMode: 'DRIVE' });
      replyParts.push(localizedPrefix(
        langInfo,
        `BOARDING & STATION CLARIFICATION: ${stopForDirs.name} (${stopForDirs.code}, ${stopForDirs.city}) serves routes ${(stopForDirs.routeCodes ?? []).join(', ')}.` +
          `${stopForDirs.enquiryPhone ? ` Station Enquiry: ${stopForDirs.enquiryPhone}.` : ''}` +
          (isVizag ? ' Note: Visakhapatnam has both RTC Complex / Dwaraka Bus Station (main APSRTC hub for Paderu & intercity buses) and Visakhapatnam Railway Station.' : '') +
          ` Road directions: ${dirUrl}`,
        `బోర్డింగ్ స్టేషన్ సమాచారం: ${stopForDirs.name} (${stopForDirs.code}). ఎంక్వైరీ: ${stopForDirs.enquiryPhone || '149'}.`,
        `बोर्डिंग स्टेशन जानकारी: ${stopForDirs.name} (${stopForDirs.code}). पूछताछ: ${stopForDirs.enquiryPhone || '149'}.`,
      ));
      citations.push({
        title: `Station Guide · ${stopForDirs.name}`,
        source: 'Smart Track Stop Directory',
        verified: stopForDirs.dataLabel === 'verified-town-stop',
        url: dirUrl,
      });
      suggestedActions.push(
        { label: `Explore ${stopForDirs.name}`, path: `/passenger/stops?q=${encodeURIComponent(stopForDirs.name)}` },
        { label: 'Station Guide', path: '/passenger/station-guide' },
      );
    } else {
      replyParts.push(localizedPrefix(
        langInfo,
        'Tell me your starting city/stop and destination so I can clarify the exact boarding terminal and connecting hub.',
        'మీరు ఎక్కడి నుండి ఎక్కడికి వెళ్లాలనుకుంటున్నారో చెబితే సరైన బస్ స్టేషన్ మరియు రూట్ చూపిస్తాను.',
        'कृपया अपना शुरुआती स्टॉप और गंतव्य बताएं ताकि मैं सही बस स्टेशन और रूट बता सकूं।',
      ));
      clarifyingQuestions.push(
        { label: 'Paderu → Visakhapatnam boarding', prompt: 'Where do I board the Paderu to Visakhapatnam bus?' },
        { label: 'Visakhapatnam RTC Complex vs Railway Station', prompt: 'Which stop in Visakhapatnam has Paderu buses?' },
      );
    }
  } else if (intent === 'route_lookup') {
    if (!effectiveFrom || !effectiveTo) {
      const known = effectiveFrom || effectiveTo || extractedPlaces?.singlePlace || '';
      replyParts.push(localizedPrefix(
        langInfo,
        known
          ? `You mentioned "${known}". Where are you travelling ${effectiveFrom ? 'to' : 'from'}? Share both origin and destination so I can check direct/connecting routes, road distances, and simulated buses.`
          : 'Please share both your starting stop and destination city to search routes and road distances.',
        known
          ? `మీరు "${known}" చెప్పారు. మీరు ఎక్కడి నుండి ఎక్కడికి వెళ్లాలి? దయచేసి ప్రారంభ మరియు గమ్య స్థానం చెప్పండి.`
          : 'దయచేసి ప్రారంభ మరియు గమ్య స్థానం చెప్పండి.',
        known
          ? `आपने "${known}" बताया है। कृपया अपना पूरा मार्ग (कहाँ से कहाँ तक) बताएं ताकि मैं रूट और दूरी दिखा सकूं।`
          : 'कृपया अपना शुरुआती स्थान और गंतव्य दोनों बताएं।',
      ));
      if (known && normalizeText(known).includes('paderu')) {
        clarifyingQuestions.push(
          { label: 'Paderu → Visakhapatnam', prompt: 'Buses from Paderu to Visakhapatnam' },
          { label: 'Paderu → Araku', prompt: 'Buses from Paderu to Araku' },
          { label: 'Paderu → Narsipatnam', prompt: 'Buses from Paderu to Narsipatnam' },
        );
      } else if (known) {
        clarifyingQuestions.push(
          { label: `From Paderu to ${known}`, prompt: `How do I travel from Paderu to ${known}?` },
          { label: `From Visakhapatnam to ${known}`, prompt: `How do I travel from Visakhapatnam to ${known}?` },
        );
      }
    } else {
      const { direct, alternatives, hubConnections, roadEstimate } = await evaluateJourneys(effectiveFrom, effectiveTo);
      const involvesPaderu = normalizeText(effectiveFrom).includes('paderu') || normalizeText(effectiveTo).includes('paderu');
      const targetCity = normalizeText(effectiveFrom).includes('paderu') ? effectiveTo : effectiveFrom;
      const hubMatch = involvesPaderu
        ? paderuNetwork.connectingHubRecommendations.find((item) => normalizeText(item.target).includes(normalizeText(targetCity)))
        : null;

      if (direct.length > 0) {
        const first = direct[0];
        const seg = first.segments[0];
        const paderuMatch = paderuRoutes.find((item) => item.code === seg.route.code);
        previewRoutes.push(seg.route);

        const routeBuses = buses.filter((b) => b.routeId === seg.route.code);
        for (const b of routeBuses.slice(0, 2)) {
          const { enriched, route } = enrichBusWithContext(b);
          busCards.push(toBusCard(enriched, route));
        }
        for (const j of direct.slice(0, 2)) {
          journeyCards.push(toJourneyCard(j, effectiveFrom, effectiveTo, roadEstimate));
        }

        const distText = roadEstimate?.available
          ? `${roadEstimate.distanceKm} km road distance (Google Routes API), ~${roadEstimate.durationMins} min drive`
          : `~${seg.distanceKm ?? seg.route.distanceKm} km (${seg.distanceSource || 'corridor-polyline'}), ~${first.durationMins} min estimated`;
        const distForFare = Number(roadEstimate?.distanceKm ?? seg.distanceKm ?? seg.route.distanceKm ?? 50);
        const demoFareBands = {
          Pallevelugu: Math.max(25, Math.round(distForFare * 1.05)),
          Express: Math.max(40, Math.round(distForFare * 1.45)),
          'Ultra Deluxe': Math.max(70, Math.round(distForFare * 2.05)),
        };
        const fareText = paderuMatch?.indicativeFareInr?.min
          ? `Indicative aggregator fare band: Rs ${paderuMatch.indicativeFareInr.min}–${paderuMatch.indicativeFareInr.max} (unverified; confirm on apsrtconline.in).`
          : `Demo prototype fare estimate (~${distForFare} km): Pallevelugu ~Rs ${demoFareBands.Pallevelugu}, Express ~Rs ${demoFareBands.Express}, Ultra Deluxe ~Rs ${demoFareBands['Ultra Deluxe']} (demo estimate only — confirm official APSRTC stage fare on apsrtconline.in).`;
        const windowNote = paderuMatch?.operatingWindowNote ? ` ${paderuMatch.operatingWindowNote}` : '';
        const busNote = busCards[0]
          ? ` Bus ${busCards[0].busNumber}: [${formatGpsStatusTag(busCards[0])}]${busCards[0].etaMinutes != null ? `, ~${busCards[0].etaMinutes} min ETA` : ''}.`
          : '';

        replyParts.push(localizedPrefix(
          langInfo,
          `Found ${direct.length} direct route(s) from ${seg.from} to ${seg.to}: ${seg.route.name} (${seg.route.code}) · ${distText} across ${seg.stops.length} stops.${busNote} ${fareText}${windowNote}`,
          `${seg.from} నుండి ${seg.to} వరకు ${seg.route.name} (${seg.route.code}) మార్గం అందుబాటులో ఉంది (${distText}). ఖచ్చితమైన సమయాలకు apsrtconline.in చూడండి.`,
          `${seg.from} से ${seg.to} के लिए ${seg.route.name} (${seg.route.code}) मार्ग उपलब्ध है (${distText})। सही समय और टिकट के लिए apsrtconline.in देखें।`,
        ));

        citations.push({
          title: `${seg.route.name} (${seg.route.code})`,
          source: paderuMatch ? 'Paderu Corridor Dataset (indicative window/fare)' : 'Smart Track Corridor Dataset',
          verified: Boolean(paderuMatch),
        });
        suggestedActions.push(
          { label: `Open ${effectiveFrom} → ${effectiveTo} Routes`, path: `/passenger/routes?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}` },
          ...(busCards[0] ? [{ label: `Track ${busCards[0].busNumber}`, path: busCards[0].trackingPath }] : []),
        );
      } else if (alternatives.length > 0 || hubConnections.length > 0) {
        const options = [...alternatives, ...hubConnections].slice(0, 3);
        for (const opt of options) {
          journeyCards.push(toJourneyCard(opt, effectiveFrom, effectiveTo, roadEstimate));
          for (const seg of opt.segments ?? []) {
            if (seg.route) previewRoutes.push(seg.route);
          }
        }
        const bestCard = journeyCards[0];
        replyParts.push(localizedPrefix(
          langInfo,
          `No direct route from ${effectiveFrom} to ${effectiveTo} exists in the current dataset. Connecting option via ${bestCard.transferStop}: ~${bestCard.durationMins} min total` +
            `${bestCard.roadDistanceKm ? ` (${bestCard.roadDistanceKm} km, ${bestCard.distanceSource})` : ''}` +
            `${bestCard.transferWaitMins ? `, incl. ~${bestCard.transferWaitMins} min ${bestCard.waitBasis} transfer wait` : ''}. Confirm connections on apsrtconline.in.`,
          `${effectiveFrom} నుండి ${effectiveTo} కు నేరుగా బస్సు లేదు; ${bestCard.transferStop} మీదుగా కనెక్టింగ్ మార్గం ఉంది (~${bestCard.durationMins} నిమిషాలు).`,
          `${effectiveFrom} से ${effectiveTo} के लिए सीधी बस नहीं है; ${bestCard.transferStop} के माध्यम से कनेक्टिंग विकल्प उपलब्ध है (~${bestCard.durationMins} मिनट)।`,
        ));
        citations.push({
          title: `Connecting Journey (${effectiveFrom} → ${effectiveTo})`,
          source: 'Smart Track Journey Planner',
          verified: false,
        });
        suggestedActions.push({
          label: `View Connecting Routes`,
          path: `/passenger/routes?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}`,
        });
      } else if (hubMatch) {
        replyParts.push(
          `There is no verified direct daily service between Paderu and ${targetCity}. ${hubMatch.note} Recommended transfer hub(s): ${hubMatch.transferHubs.join(', ')}.`,
        );
        citations.push({
          title: `Paderu Hub Guidance · ${hubMatch.target}`,
          source: 'Verified Paderu Connectivity Directory',
          verified: true,
          url: verifiedOfficialLinks.apsrtcOnline,
        });
        suggestedActions.push({ label: 'Search Connecting Routes', path: '/passenger/routes' });
      } else {
        replyParts.push(localizedPrefix(
          langInfo,
          `No verified route between "${effectiveFrom}" and "${effectiveTo}" is available in Smart Track or Paderu network records. I will not invent routes, timings, or fares — please check https://www.apsrtconline.in/ or call APSRTC Helpline 149 / 0866-2570005.`,
          `"${effectiveFrom}" నుండి "${effectiveTo}" వరకు ధృవీకరించబడిన రూట్ మా డేటాలో లేదు. దయచేసి apsrtconline.in లేదా 149 లో తనిఖీ చేయండి.`,
          `"${effectiveFrom}" से "${effectiveTo}" के लिए हमारे डेटा में कोई सत्यापित रूट उपलब्ध नहीं है। कृपया apsrtconline.in या 149 पर जांचें।`,
        ));
        citations.push({
          title: 'APSRTC Official Route & Schedule Lookup',
          source: verifiedOfficialLinks.apsrtcOnline,
          verified: true,
          url: verifiedOfficialLinks.apsrtcOnline,
        });
      }
    }
  } else if (intent === 'app_overview_query') {
    const activeBusesCount = buses.filter((b) => ['active', 'delayed'].includes(b.status)).length;
    const confirmedBookings = bookingsList.filter((b) => b.status === 'confirmed').length;
    const driversCount = crewList.filter((c) => c.role === 'driver').length;
    const conductorsCount = crewList.filter((c) => c.role === 'conductor').length;
    replyParts.push(localizedPrefix(
      langInfo,
      `APSRTC Smart Track Web App Overview (Live Backend Data):\n` +
        `• Portals: Passenger (/passenger: Home, Search Routes, Live Tracking, Bus Stops, Station Guide, Follow My Journey, Demo Reservations, Journey Assistance, AI Assistant, Complaints, Profile), Crew (/crew: Dashboard, Assigned Bus & Duty, Active Trip, GPS Status, Operations, Safety/SOS), Administration (/admin: Fleet, Depots, Routes, Stops, Trips, Crew, Bookings, Complaints, Incidents, Reports), and Smart Intelligence (/intelligence: ETA, Delay, Route Performance, Anomaly Detection).\n` +
        `• Live Fleet & Locations: ${buses.length} demo buses (${activeBusesCount} active/delayed) across ${routes.length} routes (${paderuRoutes.length} Paderu corridors), ${stops.length} stops, and ${depots.length} depots.\n` +
        `• Staff / Crew: ${crewList.length} demo crew (${driversCount} drivers, ${conductorsCount} conductors).\n` +
        `• Trips & Demo Tickets: ${trips.length} scheduled/active trips, ${bookingsList.length} demo bookings (${confirmedBookings} confirmed), ${complaintsList.length} complaints, ${incidents.length} incidents, and ${sosList.length} SOS alerts.\n` +
        `Note: GPS positions are SIMULATED (unless crew/authorized GPS is reported) and reservations are local demo tickets only.`,
      `APSRTC Smart Track యాప్ వివరాలు: ${buses.length} డెమో బస్సులు, ${routes.length} రూట్లు, ${stops.length} స్టాపులు, ${crewList.length} మంది సిబ్బంది, ${trips.length} ట్రిప్పులు మరియు ${bookingsList.length} డెమో టికెట్ బుకింగ్‌లు ఉన్నాయి.`,
      `APSRTC Smart Track ऐप विवरण: ${buses.length} डेमो बसें, ${routes.length} रूट, ${stops.length} स्टॉप, ${crewList.length} कर्मचारी, ${trips.length} ट्रिप और ${bookingsList.length} डेमो टिकट बुकिंग उपलब्ध हैं।`,
    ));
    citations.push({
      title: 'Smart Track Live Backend Snapshot',
      source: 'Backend Repository (demo & verified reference data)',
      verified: false,
    });
    suggestedActions.push(
      { label: 'Search Routes', path: '/passenger/routes' },
      { label: 'Live Tracking', path: '/passenger/tracking' },
      { label: 'Demo Reservations', path: '/passenger/reservations' },
    );
  } else if (intent === 'bookings_summary_query') {
    const confirmedBookings = bookingsList.filter((b) => b.status === 'confirmed').length;
    const cancelledBookings = bookingsList.filter((b) => b.status === 'cancelled').length;
    const bookableTrips = trips
      .filter((t) => ['scheduled', 'boarding', 'in_progress'].includes(t.status))
      .slice(0, 4)
      .map((t) => `${t.tripCode} (${t.routeId}, ${t.busType || 'Express'}, demo fare Rs ${t.fare ?? 'N/A'}, ${t.availableSeats ?? t.capacity ?? 40} seats left)`)
      .join('; ');
    replyParts.push(localizedPrefix(
      langInfo,
      `Demo Tickets & Reservations Summary: There are ${bookingsList.length} demonstration booking(s) in the backend (${confirmedBookings} confirmed, ${cancelledBookings} cancelled). Bookable demo trips include: ${bookableTrips || 'check Reservations page'}. Remember: Smart Track reservations are local demonstration tickets only — official APSRTC tickets must be booked on apsrtconline.in.`,
      `డెమో టికెట్ బుకింగ్‌లు: ${bookingsList.length} బుకింగ్‌లు (${confirmedBookings} కన్ఫర్మ్, ${cancelledBookings} రద్దు). అధికారిక టికెట్ల కోసం apsrtconline.in చూడండి.`,
      `डेमो टिकट बुकिंग: ${bookingsList.length} बुकिंग (${confirmedBookings} कन्फर्म, ${cancelledBookings} रद्द)। आधिकारिक टिकट के लिए apsrtconline.in देखें।`,
    ));
    citations.push({
      title: 'Demo Reservations & OPRS Policy',
      source: verifiedOfficialLinks.apsrtcOnline,
      verified: true,
      url: verifiedOfficialLinks.apsrtcOnline,
    });
    suggestedActions.push({ label: 'Open Demo Reservations', path: '/passenger/reservations' });
  } else if (intent === 'fleet_inventory_query') {
    const placeFilter = extractedPlaces?.singlePlace || effectiveTo || effectiveFrom || '';
    const filterNorm = normalizeText(placeFilter);
    const matchingRoutes = filterNorm
      ? routes.filter((r) =>
          normalizeText(`${r.code} ${r.name} ${r.origin} ${r.destination} ${(r.stops ?? []).join(' ')}`).includes(filterNorm),
        )
      : routes;
    const matchingRouteCodes = new Set(matchingRoutes.map((r) => r.code));
    const matchingBuses = filterNorm
      ? buses.filter((b) => matchingRouteCodes.has(b.routeId) || (filterNorm.includes('paderu') && b.depotId === 'depot-pdr'))
      : buses;

    for (const b of matchingBuses.slice(0, 3)) {
      const { enriched, route } = enrichBusWithContext(b);
      busCards.push(toBusCard(enriched, route));
      if (route) previewRoutes.push(route);
    }

    const activeCount = matchingBuses.filter((b) => ['active', 'delayed'].includes(b.status)).length;
    const busListText = matchingBuses.length > 0
      ? matchingBuses.map((b) => `${b.busNumber} (${b.routeId || 'unassigned'}, ${b.busType || 'Express'}, ${b.status})`).join('; ')
      : 'none in the current demo fleet';
    const scopeLabel = placeFilter || 'the Smart Track network';

    replyParts.push(localizedPrefix(
      langInfo,
      `Backend Fleet Inventory (${scopeLabel}): There are ${matchingBuses.length} demonstration bus(es) (${activeCount} active/delayed) across ${matchingRoutes.length} corridor(s): ${busListText}. Note: these are local demonstration fleet records, not official APSRTC live depot allocations.`,
      `${scopeLabel} కోసం డెమో ఫ్లీట్‌లో ${matchingBuses.length} బస్సులు (${activeCount} యాక్టివ్) ఉన్నాయి.`,
      `${scopeLabel} के लिए डेमो फ्लीट में ${matchingBuses.length} बसें (${activeCount} सक्रिय) हैं।`,
    ));
    citations.push({
      title: `Smart Track Demo Fleet (${matchingBuses.length} buses)`,
      source: 'Backend Fleet Repository (demo records)',
      verified: false,
    });
    suggestedActions.push(
      { label: 'View Live Tracking', path: '/passenger/tracking' },
      { label: 'Station Guide', path: '/passenger/station-guide' },
    );
  } else if (intent === 'crew_staff_query') {
    const filterNorm = normalizeText(extractedPlaces?.singlePlace || effectiveTo || effectiveFrom || '');
    const matchingCrew = filterNorm.includes('paderu')
      ? crewList.filter((c) => c.depotId === 'depot-pdr')
      : crewList;
    const drivers = matchingCrew.filter((c) => c.role === 'driver').length;
    const conductors = matchingCrew.filter((c) => c.role === 'conductor').length;
    const onDuty = matchingCrew.filter((c) => c.dutyStatus === 'on-duty').length;
    const scopeLabel = filterNorm.includes('paderu') ? 'Paderu Depot (demo)' : 'Smart Track (all demo depots)';

    replyParts.push(localizedPrefix(
      langInfo,
      `Backend Staff / Crew Summary (${scopeLabel}): There are ${matchingCrew.length} demonstration crew member(s) registered in the backend (${drivers} driver(s), ${conductors} conductor(s); ${onDuty} currently on-duty). Total network crew in backend: ${crewList.length}. Note: these are local demonstration crew records, not official APSRTC HR figures.`,
      `${scopeLabel} డెమో రికార్డులలో ${matchingCrew.length} మంది సిబ్బంది (${drivers} డ్రైవర్లు, ${conductors} కండక్టర్లు) ఉన్నారు.`,
      `${scopeLabel} डेमो रिकॉर्ड में ${matchingCrew.length} कर्मचारी (${drivers} ड्राइवर, ${conductors} कंडक्टर) हैं।`,
    ));
    citations.push({
      title: `Smart Track Demo Crew Directory (${matchingCrew.length} staff)`,
      source: 'Backend Crew Repository (demo records)',
      verified: false,
    });
    suggestedActions.push(
      { label: 'Crew Portal', path: '/crew' },
      { label: 'Station Guide', path: '/passenger/station-guide' },
    );
  } else if (intent === 'stop_lookup' && matchedStop) {
    previewStops.push(matchedStop);
    const nextEtas = buses
      .filter((bus) => ['active', 'delayed'].includes(bus.status) && matchedStop.routeCodes?.includes(bus.routeId))
      .flatMap((bus) => {
        const route = routes.find((item) => item.code === bus.routeId);
        if (!route) return [];
        const trip = trips.find((item) => item.busId === bus._id && ['in_progress', 'delayed'].includes(item.status));
        return estimateStopEtas({ bus, route, stops, delayMinutes: trip?.delayMinutes ?? 0 })
          .filter((item) => item.stopId === matchedStop._id)
          .map((item) => ({ ...item, busNumber: bus.busNumber, routeCode: route.code, gpsSource: bus.gpsSource || bus.location?.source || 'simulated' }));
      })
      .sort((a, b) => (a.etaMinutes ?? 9999) - (b.etaMinutes ?? 9999));

    const busSummary = nextEtas.length
      ? `Next buses: ${nextEtas.slice(0, 3).map((b) => `${b.busNumber} (${b.routeCode}, ${b.etaMinutes != null ? `~${b.etaMinutes} min` : 'Stopped'}, ${b.gpsSource})`).join('; ')}.`
      : 'No active approaching buses in the current feed.';
    const enquiry = matchedStop.enquiryPhone ? ` Enquiry phone: ${matchedStop.enquiryPhone}.` : '';
    const facilities = matchedStop.facilities?.length ? ` Facilities: ${matchedStop.facilities.join(', ')}.` : '';
    const access = matchedStop.accessibilityFeatures?.length ? ` Accessibility: ${matchedStop.accessibilityFeatures.join(', ')}.` : '';

    replyParts.push(localizedPrefix(
      langInfo,
      `Stop "${matchedStop.name}" (${matchedStop.code}, ${matchedStop.city}) serves routes ${(matchedStop.routeCodes ?? []).join(', ') || 'none listed'}.${enquiry}${facilities}${access} ${busSummary}`,
      `స్టాప్ "${matchedStop.name}" (${matchedStop.code}) రూట్లు: ${(matchedStop.routeCodes ?? []).join(', ')}.${enquiry}`,
      `स्टॉप "${matchedStop.name}" (${matchedStop.code}) रूट: ${(matchedStop.routeCodes ?? []).join(', ')}.${enquiry}`,
    ));
    citations.push({
      title: `Stop Directory · ${matchedStop.name}`,
      source: matchedStop.dataLabel === 'verified-town-stop' ? 'Verified Stop Directory' : 'Smart Track Stop Dataset',
      verified: matchedStop.dataLabel === 'verified-town-stop',
    });
    suggestedActions.push({
      label: `Explore ${matchedStop.city} Stops`,
      path: `/passenger/stops?q=${encodeURIComponent(matchedStop.city || matchedStop.name)}`,
    });
  }

  // ==================== RAG KNOWLEDGE RETRIEVAL ====================
  const ragOutput = retrieveKnowledge({
    query: cleanMessage,
    dbKnowledge,
    routes,
    stops,
    depots,
    preferredLanguage: language,
    topK: 3,
    minScore: 1.4,
  });

  const suppressGenericDocs =
    ['app_overview_query', 'bookings_summary_query', 'fleet_inventory_query', 'crew_staff_query'].includes(intent) ||
    ((intent === 'route_lookup' || intent === 'bus_not_arrived') && (journeyCards.length > 0 || busCards.length > 0));
  if (!suppressGenericDocs || intent === 'knowledge_faq') {
    for (const hit of ragOutput.results) {
      const doc = hit.doc;
      if (!replyParts.some((part) => part.includes(doc.title))) {
        replyParts.push(`${doc.title}: ${doc.content}`);
      }
      citations.push({
        title: doc.title,
        source: doc.sourceUrl || 'APSRTC Knowledge Base',
        verified: Boolean(hit.verified),
        ...(doc.sourceUrl ? { url: doc.sourceUrl } : {}),
      });
      for (const action of doc.actions ?? []) {
        suggestedActions.push(action);
      }
    }
  }

  // ==================== ANTI-HALLUCINATION GUARDS ====================
  if (unverifiedScheduleTriggered) {
    replyParts.push(localizedPrefix(
      langInfo,
      'Verification notice: Exact 4-digit APSRTC OPRS service numbers, departure-by-departure timetables, official stage fares, and live seat availability are NOT statically bundled in this app. Confirm live schedules and seats on https://www.apsrtconline.in/ or call 149 / 0866-2570005.',
      'గమనిక: ఖచ్చితమైన 4-అంకెల OPRS సర్వీస్ నంబర్లు, సమయ పట్టిక మరియు ఖాళీ సీట్లు ఈ యాప్‌లో లేవు — apsrtconline.in లేదా 149 ద్వారా నిర్ధారించండి.',
      'सत्यापन सूचना: सटीक 4-अंकीय OPRS सर्विस नंबर, समय-सारणी और लाइव सीट उपलब्धता इस ऐप में संग्रहीत नहीं हैं — कृपया apsrtconline.in या 149 पर पुष्टि करें।',
    ));
    citations.push({
      title: 'APSRTC OPRS Live Verification Required',
      source: verifiedOfficialLinks.apsrtcOnline,
      verified: true,
      url: verifiedOfficialLinks.apsrtcOnline,
    });
  }

  if (replyParts.length === 0) {
    replyParts.push(localizedPrefix(
      langInfo,
      'I can help with grounded APSRTC information in English, Telugu, and Hindi: route & Paderu ghat planning, Google road-distance previews, live/simulated GPS bus tracking, 50 kg luggage rules, lost & found, ticket/refund steps, complaints, and 24/7 helplines (149 / 0866-2570005). I never invent unverified schedules, fares, or seat counts.',
      'రూట్లు, పాడేరు ఘాట్ బస్సులు, GPS ట్రాకింగ్, 50 కిలోల లగేజీ నియమాలు, ఫిర్యాదులు మరియు 149 హెల్ప్‌లైన్ సమాచారం కోసం నన్ను అడగండి.',
      'आप मुझसे रूट, पाडेरू घाट बसें, GPS ट्रैकिंग, 50 किग्रा सामान नियम, शिकायतें और 149 हेल्पलाइन के बारे में पूछ सकते हैं।',
    ));
    citations.push({
      title: 'APSRTC Official Passenger Portal',
      source: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      url: verifiedOfficialLinks.apsrtcHome,
    });
    suggestedActions.push(
      { label: 'Search Routes', path: '/passenger/routes' },
      { label: 'Live Tracking', path: '/passenger/tracking' },
      { label: 'Station Guide & Contacts', path: '/passenger/station-guide' },
    );
  }

  // ==================== MULTILINGUAL PHRASE HELPER ====================
  const topicByIntent = {
    bus_not_arrived: 'schedule',
    breakdown: 'breakdown',
    missed_connection: 'missed_connection',
    ticket_payment: 'booking',
    lost_luggage: 'lost_found',
    crew_complaint: 'complaints',
    emergency_sos: 'safety',
    stop_lookup: 'stops',
    route_lookup: 'paderu',
  };
  if (langInfo.isTelugu || langInfo.isHindi) {
    const phrases = getMultilingualPhrases(langInfo.language, topicByIntent[intent] ?? null);
    if (phrases.length > 0) {
      const header = langInfo.isHindi ? 'Hindi Travel Phrases (हिन्दी यात्रा सहायता):' : 'Telugu Travel Phrases (తెలుగు ప్రయాణ సహాయం):';
      const formatted = phrases.map((p) =>
        `• ${p.english}: "${langInfo.isHindi ? p.hindi : p.telugu}" (${p.transliteration})`,
      ).join('\n');
      replyParts.push(`${header}\n${formatted}`);
    }
  }

  // ==================== MAP PREVIEW & CONTEXT UPDATE ====================
  if (previewStops.length === 0 && previewRoutes.length > 0) {
    const routeCodes = new Set(previewRoutes.map((r) => r.code));
    previewStops = stops.filter((s) => s.routeCodes?.some((c) => routeCodes.has(c)));
  }
  const mapPreviewBuses = busCards.map((card) => buses.find((b) => String(b._id) === String(card.busId))).filter(Boolean)
    .map((bus) => enrichBusWithContext(bus).enriched);

  const mapPreview = buildMapPreview({
    title: effectiveFrom && effectiveTo ? `${effectiveFrom} → ${effectiveTo}` : busCards[0] ? `${busCards[0].busNumber} (${busCards[0].routeCode})` : 'Route & Bus Preview',
    stops: previewStops,
    buses: mapPreviewBuses,
    routes: dedupeBy(previewRoutes, (r) => r.code),
    roadPath: previewRoadPath,
  });

  const languageHint = langInfo.isTelugu
    ? 'en+te-transliteration'
    : langInfo.isHindi
      ? 'en+hi-transliteration'
      : 'en';

  const updatedContext = {
    ...(effectiveFrom ? { from: effectiveFrom } : {}),
    ...(effectiveTo ? { to: effectiveTo } : {}),
    ...(busCards[0]?.busId ? { busId: busCards[0].busId } : context.busId ? { busId: context.busId } : {}),
    ...(busCards[0]?.routeCode ? { routeCode: busCards[0].routeCode } : previewRoutes[0]?.code ? { routeCode: previewRoutes[0].code } : context.routeCode ? { routeCode: context.routeCode } : {}),
    ...(matchedStop?.code ? { stopCode: matchedStop.code } : context.stopCode ? { stopCode: context.stopCode } : {}),
    ...(busTypeFilter ? { busType: busTypeFilter } : {}),
    lastIntent: intent,
    language: langInfo.language,
  };

  const deterministicReply = replyParts.join('\n\n');
  let finalReply = deterministicReply;
  let llmProvider = 'local-rag';

  if (env.GEMINI_API_KEY && process.env.NODE_ENV !== 'test') {
    try {
      const targetLang = langInfo.baseLanguage === 'te'
        ? 'Telugu (with clear English terms where helpful)'
        : langInfo.baseLanguage === 'hi'
          ? 'Hindi (with clear English terms where helpful)'
          : 'English';

      const groundingSnapshot = {
        intent,
        portals: [
          'Passenger (/passenger, /passenger/routes, /passenger/tracking, /passenger/stops, /passenger/station-guide, /passenger/follow-journey, /passenger/reservations, /passenger/assistance, /passenger/assistant, /passenger/complaints, /passenger/profile)',
          'Crew (/crew, /crew/assigned-bus, /crew/active-trip, /crew/gps-status, /crew/operations, /crew/report-delay, /crew/report-incident, /crew/safety)',
          'Admin (/admin, /admin/live-fleet, /admin/depots, /admin/buses, /admin/routes, /admin/stops, /admin/trips, /admin/crew, /admin/bookings, /admin/complaints, /admin/incidents, /admin/reports)',
          'Intelligence (/intelligence, /intelligence/eta-analytics, /intelligence/delay-analysis, /intelligence/route-performance, /intelligence/historical-data, /intelligence/anomaly-detection)',
        ],
        backendCounts: {
          totalBuses: buses.length,
          activeOrDelayedBuses: buses.filter((b) => ['active', 'delayed'].includes(b.status)).length,
          totalRoutes: routes.length,
          paderuCorridors: paderuRoutes.length,
          totalStops: stops.length,
          totalDepots: depots.length,
          totalTrips: trips.length,
          totalCrew: crewList.length,
          totalBookings: bookingsList.length,
          confirmedBookings: bookingsList.filter((b) => b.status === 'confirmed').length,
          totalComplaints: complaintsList.length,
          openIncidents: incidents.filter((i) => i.status !== 'closed').length,
          openSosAlerts: sosList.filter((s) => s.status !== 'resolved').length,
        },
        liveBuses: buses.slice(0, 20).map((b) => ({
          busNumber: b.busNumber,
          registrationNumber: b.registrationNumber,
          routeId: b.routeId,
          busType: b.busType,
          status: b.status,
          speedKph: b.speedKph,
          lat: b.location?.lat,
          lng: b.location?.lng,
          gpsSource: b.gpsSource || b.location?.source || 'simulated',
          trackingStatus: b.trackingStatus || 'simulated',
        })),
        staffDirectory: crewList.slice(0, 20).map((c) => ({
          name: c.name,
          role: c.role,
          employeeCode: c.employeeCode,
          depotId: c.depotId,
          busId: c.busId,
          dutyStatus: c.dutyStatus,
        })),
        routesAndDistances: routes.slice(0, 25).map((r) => ({
          code: r.code,
          name: r.name,
          origin: r.origin,
          destination: r.destination,
          distanceKm: r.distanceKm,
          estimatedDurationMins: r.estimatedDurationMins,
          busTypes: r.busTypes,
          isGhat: Boolean(r.isGhat),
          indicativeFareInr: r.indicativeFareInr ?? null,
        })),
        tripsAndDemoFares: trips.slice(0, 15).map((t) => ({
          tripCode: t.tripCode,
          serviceNumber: t.serviceNumber,
          routeId: t.routeId,
          busId: t.busId,
          status: t.status,
          delayMinutes: t.delayMinutes,
          demoFareInr: t.fare,
          availableSeats: t.availableSeats,
          capacity: t.capacity,
        })),
        depots: depots.map((d) => ({ code: d.code, name: d.name, district: d.district, enquiryPhones: d.enquiryPhones })),
        matchedBuses: busCards.slice(0, 3),
        matchedJourneys: journeyCards.slice(0, 3),
        citations: dedupeBy(citations, (c) => `${c.title}:${c.source}`).slice(0, 5),
        deterministicDraft: deterministicReply,
      };

      const systemPrompt = [
        'You are the APSRTC Smart Track AI Transport Assistant.',
        `Respond concisely and helpfully in ${targetLang}.`,
        'CRITICAL GROUNDING RULES:',
        '1. Use ONLY the facts, numbers, bus registrations, routes, fares, and contacts in the provided JSON groundingSnapshot.',
        '2. NEVER invent 4-digit OPRS service numbers, exact departure timetables, seat availability, or unverified fares.',
        '3. NEVER claim a complaint, lost-property report, or SOS alert was submitted.',
        '4. Clearly distinguish SIMULATED GPS / demo records from verified public facts.',
        `Grounding Snapshot:\n${JSON.stringify(groundingSnapshot)}`,
      ].join('\n');

      const contents = [
        ...(Array.isArray(history) ? history.slice(-6) : []).map((item) => ({
          role: item.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(item.text || '').slice(0, 1500) }],
        })),
        { role: 'user', parts: [{ text: cleanMessage }] },
      ];

      const geminiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
          }),
          signal: AbortSignal.timeout(10000),
        },
      );
      if (geminiResponse.ok) {
        const geminiPayload = await geminiResponse.json();
        const candidateText = geminiPayload?.candidates?.[0]?.content?.parts
          ?.map((part) => part?.text || '')
          .join('')
          .trim();
        if (candidateText) {
          finalReply = candidateText;
          llmProvider = 'gemini';
        }
      }
    } catch {
      // Fall back cleanly to deterministic grounded RAG reply
    }
  }

  return {
    reply: finalReply,
    llmProvider,
    detectedLanguage: langInfo.language,
    languageHint,
    intent,
    ...(troubleshootingStep ? { troubleshootingStep } : {}),
    clarifyingQuestions: dedupeBy(clarifyingQuestions, (q) => q.prompt).slice(0, 4),
    cards: {
      journeys: dedupeBy(journeyCards, (j) => `${j.routeCode}:${j.from}:${j.to}:${j.transferStop || ''}`).slice(0, 3),
      buses: dedupeBy(busCards, (b) => b.busId).slice(0, 3),
      ...(mapPreview ? { mapPreview } : {}),
    },
    citations: dedupeBy(citations, (c) => `${c.title}:${c.source}`).slice(0, 5),
    suggestedActions: dedupeBy(suggestedActions, (a) => a.path).slice(0, 4),
    updatedContext,
    grounded: true,
    unverifiedNotice: unverifiedScheduleTriggered
      ? 'Exact OPRS 4-digit service numbers, official fares, and live seat inventory require confirmation on apsrtconline.in.'
      : 'Demo schedules/simulated GPS are illustrative only; verify official timings via 149 or apsrtconline.in.',
    answeredAt: new Date().toISOString(),
  };
}

export async function generateOperationalInsights({ depotId, days } = {}) {
  const [rawBuses, rawTrips, rawRoutes, rawIncidents, rawSos] = await Promise.all([
    listRecords('buses'),
    listRecords('trips'),
    listRecords('routes'),
    listRecords('incidents'),
    listRecords('sosAlerts').catch(() => []),
  ]);

  const routes = depotId ? rawRoutes.filter((r) => r.depotId === depotId) : rawRoutes;
  const routeCodes = new Set(routes.map((r) => r.code));
  const buses = depotId ? rawBuses.filter((b) => b.depotId === depotId || routeCodes.has(b.routeId)) : rawBuses;
  const trips = depotId ? rawTrips.filter((t) => t.depotId === depotId || routeCodes.has(t.routeId)) : rawTrips;
  const incidents = depotId ? rawIncidents.filter((i) => !i.routeCode || routeCodes.has(i.routeCode)) : rawIncidents;
  const sosAlerts = rawSos.filter((s) => s.status !== 'resolved');

  const summaryBase = summarizeOperations({ buses, trips, routes, incidents });
  const delays = analyzeDelays(trips, routes);
  const routePerf = analyzeRoutePerformance(trips, routes, buses);
  const rawAnomalies = detectDemoAnomalies(buses, incidents);

  const activeBuses = buses.filter((b) => ['active', 'delayed'].includes(b.status));
  const avgSpeedKph = activeBuses.length
    ? Math.round(activeBuses.reduce((sum, b) => sum + (b.speedKph ?? 0), 0) / activeBuses.length)
    : 0;
  const ghatRoutes = routes.filter((r) => r.isGhat).length;

  const summary = {
    ...summaryBase,
    avgSpeedKph,
    ghatRoutes,
    openSosAlerts: sosAlerts.length,
    filter: { depotId: depotId || 'all', days: Number(days) || 7 },
  };

  const delayHotspots = delays
    .map((item) => {
      const route = routes.find((r) => r.code === item.routeCode);
      const perf = routePerf.find((p) => p.routeCode === item.routeCode);
      const relatedIncidents = incidents.filter((inc) => inc.routeCode === item.routeCode && inc.status !== 'closed');
      const severity = item.averageDelayMinutes >= 15 || relatedIncidents.length > 0
        ? 'high'
        : item.averageDelayMinutes > 5
          ? 'medium'
          : 'low';

      const reasons = [];
      if (route?.isGhat) reasons.push('Ghat terrain with curves and elevation changes reduces average cruising speed.');
      if (item.delayedTrips > 0) reasons.push(`${item.delayedTrips} of ${item.trips} trip(s) recorded >5 min delay (avg ${item.averageDelayMinutes} min).`);
      if (relatedIncidents.length > 0) reasons.push(`${relatedIncidents.length} active operational incident(s): ${relatedIncidents[0].description}`);
      if (reasons.length === 0) reasons.push('Operating within normal demonstration schedule tolerances.');

      return {
        routeCode: item.routeCode,
        routeName: item.routeName,
        isGhat: Boolean(route?.isGhat),
        trips: item.trips,
        delayedTrips: item.delayedTrips,
        averageDelayMinutes: item.averageDelayMinutes,
        activeBuses: perf?.activeBuses ?? 0,
        severity,
        explanation: reasons.join(' '),
      };
    })
    .sort((a, b) => b.averageDelayMinutes - a.averageDelayMinutes || b.delayedTrips - a.delayedTrips);

  const anomalyExplanations = [
    ...rawAnomalies.map((anomaly) => {
      const route = routes.find((r) => r.code === anomaly.routeCode);
      const explanation = anomaly.type === 'low-speed'
        ? `Vehicle ${anomaly.busNumber} on ${anomaly.routeCode} is moving below the 20 km/h demo threshold. ${route?.isGhat ? 'Likely ghat-road gradient, hairpin slowdown, or fog caution.' : 'Likely urban traffic congestion or prolonged boarding stop.'}`
        : `Reported operational incident on ${anomaly.routeCode || 'network'}: "${anomaly.description}". Recommend monitoring nearby trip ETAs and notifying affected passengers.`;
      const recommendedAction = anomaly.type === 'low-speed'
        ? 'Verify crew status via Crew GPS & adjust downstream stop ETA buffer.'
        : 'Review incident log in Admin portal and broadcast passenger advisory if delay exceeds 15 min.';
      return { ...anomaly, isGhat: Boolean(route?.isGhat), explanation, recommendedAction };
    }),
    ...sosAlerts.map((sos) => ({
      id: sos._id,
      type: 'sos-alert',
      severity: 'high',
      routeCode: sos.routeCode || 'N/A',
      description: sos.message || 'Active SOS emergency alert awaiting resolution.',
      source: 'sos-feed',
      explanation: `Active ${sos.reporterRole || 'user'} SOS alert (${sos.status}) requires immediate operations review.`,
      recommendedAction: 'Acknowledge alert in Admin Incidents & SOS and coordinate with nearest depot/112.',
    })),
  ];

  const topHotspot = delayHotspots[0];
  const narratives = [
    `Fleet snapshot: ${summary.fleet.active} of ${summary.fleet.total} demo buses active (${summary.fleet.delayed} delayed), averaging ${avgSpeedKph} km/h across ${summary.routes.active} active routes (${ghatRoutes} ghat corridors).`,
    `Schedule adherence: ${summary.trips.onTimePercent}% of ${summary.trips.measured} measured demo trips are within the 5-minute on-time window.`,
    topHotspot && topHotspot.averageDelayMinutes > 0
      ? `Primary delay hotspot: ${topHotspot.routeName} (${topHotspot.routeCode}) averaging +${topHotspot.averageDelayMinutes} min delay.`
      : 'No severe route-level delay hotspots detected in current demo trips.',
    anomalyExplanations.length > 0
      ? `Attention required: ${anomalyExplanations.length} active anomaly/incident item(s) flagged for review.`
      : 'No active speed or incident anomalies detected.',
  ];

  return {
    summary,
    delayHotspots,
    anomalyExplanations,
    narratives,
    highlights: narratives,
    dataNotice: 'Computed from local demonstration telemetry and simulated GPS; not live APSRTC production telemetry.',
    generatedAt: new Date().toISOString(),
  };
}

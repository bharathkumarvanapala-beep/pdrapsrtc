import {
  hindiPhrases,
  knowledgeDocs as staticKnowledgeDocs,
  multilingualPlaceAliases,
  teluguPhrases,
  verifiedOfficialLinks,
} from '../data/knowledge.data.js';
import { paderuDepot, paderuNetwork, paderuRoutes } from '../data/paderu.data.js';

const TELUGU_SCRIPT_RE = /[\u0C00-\u0C7F]/;
const HINDI_SCRIPT_RE = /[\u0900-\u097F]/;
const LATIN_WORD_RE = /[a-z]/i;

const TELUGU_TRANSLIT_WORDS = new Set([
  'bussu', 'eppudu', 'ekkada', 'ela', 'nundi', 'varaku', 'velthundi', 'veltundaa', 'velthundaa',
  'sahayam', 'dhanyavadalu', 'namaskaram', 'telugu', 'cheppandi', 'tickettu', 'vastundi',
  'undi', 'ledu', 'kavali', 'bhadram', 'dhara', 'entha', 'firyadu', 'raaledu', 'raledu',
  'paadaipoyindi', 'marchipoyanu', 'pogottukunnanu', 'taruvati', 'chala', 'late', 'dabbulu',
]);

const HINDI_TRANSLIT_WORDS = new Set([
  'bas', 'kab', 'kahan', 'kaha', 'kitna', 'kitne', 'kiraya', 'bhada', 'madad', 'shikayat',
  'samay', 'tikat', 'saman', 'saaman', 'kho', 'gaya', 'gayi', 'aayegi', 'aayi', 'nahi',
  'chahiye', 'kharab', 'hindi', 'kripya', 'namaste', 'dhanyavaad', 'batao', 'bataiye',
  'jaana', 'jana', 'jaati', 'jati', 'chhoot', 'chhut', 'agli', 'doosri', 'dusri', 'kaun',
  'se', 'tak', 'mein',
]);

const STOPWORDS = new Set([
  // English functional words + overly generic domain words that appear in every doc
  'the', 'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'a', 'an', 'and', 'or',
  'of', 'to', 'from', 'in', 'on', 'at', 'by', 'for', 'with', 'about', 'into', 'via',
  'can', 'could', 'should', 'would', 'will', 'do', 'does', 'did', 'have', 'has', 'had',
  'what', 'when', 'where', 'which', 'who', 'whom', 'how', 'why', 'this', 'that', 'these',
  'those', 'my', 'your', 'our', 'me', 'you', 'we', 'they', 'it', 'its', 'please', 'tell',
  'give', 'show', 'need', 'want', 'know', 'get', 'find', 'there', 'here', 'any', 'some',
  'bus', 'buses', 'apsrtc', 'smart', 'track', 'service', 'services',
  // Common Telugu/Hindi grammatical particles
  'lo', 'ki', 'ku', 'ga', 'ni', 'nu', 'oka', 'ee', 'aa',
  'ka', 'ke', 'ko', 'mein', 'me', 'hai', 'hain', 'ho', 'aur', 'kya', 'yeh', 'woh',
]);

const SYNONYM_GROUPS = [
  ['cancel', 'cancellation', 'refund', 'money', 'deducted', 'failed', 'radd', 'రద్దు', 'రిఫండ్', 'रद्द', 'रिफंड', 'वापसी'],
  ['book', 'booking', 'reserve', 'reservation', 'ticket', 'tickettu', 'tikat', 'టికెట్', 'బుకింగ్', 'टिकट', 'बुकिंग'],
  ['luggage', 'baggage', 'bag', 'suitcase', 'parcel', 'cargo', 'saman', 'saaman', 'లగేజీ', 'సామాను', 'బ్యాగ్', 'सामान', 'बैग', 'पार्सल'],
  ['lost', 'missing', 'left', 'forgot', 'found', 'marchipoyanu', 'pogottukunnanu', 'kho', 'chhoot', 'పోగొట్టుకున్నాను', 'మర్చిపోయాను', 'खो', 'छूट'],
  ['complaint', 'grievance', 'rude', 'misbehave', 'driver', 'conductor', 'crew', 'staff', 'firyadu', 'shikayat', 'ఫిర్యాదు', 'డ్రైవర్', 'కండక్టర్', 'शिकायत', 'ड्राइवर', 'कंडक्टर'],
  ['breakdown', 'broke', 'broken', 'stalled', 'stranded', 'puncture', 'engine', 'kharab', 'paadaipoyindi', 'relief', 'పాడైపోయింది', 'खराब'],
  ['delay', 'delayed', 'late', 'waiting', 'arrived', 'raaledu', 'raledu', 'aayi', 'ఆలస్యం', 'రాలేదు', 'देरी', 'लेट'],
  ['fare', 'price', 'cost', 'charge', 'charges', 'tariff', 'dhara', 'kiraya', 'bhada', 'ధర', 'ఛార్జీ', 'కిరాయి', 'किराया', 'भाड़ा', 'दाम'],
  ['accessibility', 'wheelchair', 'divyang', 'disabled', 'senior', 'elderly', 'concession', 'pass', 'student', 'దివ్యాంగ', 'వీల్', 'विकलांग', 'व्हीलचेयर'],
  ['sos', 'emergency', 'police', 'unsafe', 'accident', '112', '149', 'help', 'sahayam', 'madad', 'సహాయం', 'అత్యవసర', 'భద్రత', 'मदद', 'सहायता', 'आपातकालीन', 'सुरक्षा'],
  ['timetable', 'schedule', 'timing', 'timings', 'oprs', 'departure', 'arrival', 'eppudu', 'kab', 'samayam', 'samay', 'టైమ్', 'సమయం', 'समय', 'टाइमिंग'],
  ['stop', 'station', 'terminal', 'stand', 'depot', 'enquiry', 'phone', 'contact', 'ekkada', 'kahan', 'డిపో', 'బస్ స్టాప్', 'डिपो', 'स्टॉप', 'कहाँ'],
  ['connecting', 'transfer', 'change', 'hub', 'missed', 'maarali', 'badalna', 'chhoot', 'కనెక్టింగ్', 'మారాలి', 'कनेक्टिंग', 'ट्रांसफर'],
  ['distance', 'road', 'km', 'route', 'ghat', 'polyline', 'dooram', 'doori', 'దూరం', 'ఘాట్', 'दूरी', 'घाट'],
  ['policy', 'policies', 'rules', 'id', 'aadhaar', 'smoking', 'alcohol', 'pets', 'animals', 'prohibited', 'నియమాలు', 'नियम'],
  ['pallevelugu', 'express', 'deluxe', 'luxury', 'metro', 'indra', 'amaravati', 'garuda', 'ac'],
];

const SYNONYM_LOOKUP = new Map();
for (const group of SYNONYM_GROUPS) {
  for (const term of group) {
    const normalized = term.toLocaleLowerCase('en-IN');
    const existing = SYNONYM_LOOKUP.get(normalized) ?? new Set();
    for (const peer of group) {
      const pNorm = peer.toLocaleLowerCase('en-IN');
      if (pNorm !== normalized) existing.add(pNorm);
    }
    SYNONYM_LOOKUP.set(normalized, existing);
  }
}

export function normalizeText(value) {
  return String(value ?? '').trim().toLocaleLowerCase('en-IN');
}

export function tokenizeText(text, { removeStopwords = true } = {}) {
  const tokens = normalizeText(text)
    .replace(/[^\p{L}\p{N}\u0900-\u097F\u0C00-\u0C7F\s-]/gu, ' ')
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((token) => token.length >= 2);
  if (!removeStopwords) return tokens;
  const filtered = tokens.filter((token) => !STOPWORDS.has(token));
  return filtered.length > 0 ? filtered : tokens;
}

export function detectLanguage(text, preferredLanguage = 'auto') {
  const raw = String(text ?? '').trim();
  const lower = normalizeText(raw);
  const tokens = tokenizeText(raw, { removeStopwords: false });

  if (preferredLanguage === 'te') {
    return {
      language: 'te',
      baseLanguage: 'te',
      isTelugu: true,
      isHindi: false,
      hasTeluguScript: TELUGU_SCRIPT_RE.test(raw),
      hasHindiScript: false,
    };
  }
  if (preferredLanguage === 'hi') {
    return {
      language: 'hi',
      baseLanguage: 'hi',
      isTelugu: false,
      isHindi: true,
      hasTeluguScript: false,
      hasHindiScript: HINDI_SCRIPT_RE.test(raw),
    };
  }
  if (preferredLanguage === 'en') {
    return {
      language: 'en',
      baseLanguage: 'en',
      isTelugu: false,
      isHindi: false,
      hasTeluguScript: false,
      hasHindiScript: false,
    };
  }

  const hasTeluguScript = TELUGU_SCRIPT_RE.test(raw);
  const hasHindiScript = HINDI_SCRIPT_RE.test(raw);
  const hasLatin = LATIN_WORD_RE.test(raw);

  const teluguTranslitHits = tokens.filter((t) => TELUGU_TRANSLIT_WORDS.has(t)).length;
  const hindiTranslitHits = tokens.filter((t) => HINDI_TRANSLIT_WORDS.has(t)).length;

  const isTelugu = hasTeluguScript || lower.includes('telugu') || teluguTranslitHits >= 1;
  const isHindi = hasHindiScript || lower.includes('hindi') || hindiTranslitHits >= 2 || (hindiTranslitHits === 1 && !isTelugu && /\b(bas|kab|kahan|kaha|kiraya|bhada|shikayat|madad)\b/i.test(lower));

  if (hasTeluguScript && !hasLatin) {
    return { language: 'te', baseLanguage: 'te', isTelugu: true, isHindi: false, hasTeluguScript, hasHindiScript };
  }
  if (hasHindiScript && !hasLatin) {
    return { language: 'hi', baseLanguage: 'hi', isTelugu: false, isHindi: true, hasTeluguScript, hasHindiScript };
  }
  if (isTelugu && (!isHindi || hasTeluguScript || teluguTranslitHits >= hindiTranslitHits)) {
    return { language: 'te-en', baseLanguage: 'te', isTelugu: true, isHindi: false, hasTeluguScript, hasHindiScript };
  }
  if (isHindi) {
    return { language: 'hi-en', baseLanguage: 'hi', isTelugu: false, isHindi: true, hasTeluguScript, hasHindiScript };
  }
  return { language: 'en', baseLanguage: 'en', isTelugu: false, isHindi: false, hasTeluguScript, hasHindiScript };
}

export function expandQueryTokens(tokens) {
  const exactSet = new Set(tokens);
  const expandedSet = new Set();
  for (const token of tokens) {
    const syns = SYNONYM_LOOKUP.get(token);
    if (!syns) continue;
    for (const syn of syns) {
      if (!exactSet.has(syn)) expandedSet.add(syn);
    }
  }
  return {
    exactTokens: [...exactSet],
    expandedTokens: [...expandedSet],
  };
}

export function resolveCanonicalPlace(name) {
  const norm = normalizeText(name);
  if (!norm) return null;
  for (const entry of multilingualPlaceAliases) {
    if (normalizeText(entry.canonical) === norm || normalizeText(entry.city) === norm) {
      return entry.canonical;
    }
    if (entry.aliases.some((alias) => normalizeText(alias) === norm)) {
      return entry.canonical;
    }
  }
  return null;
}

export function buildMultilingualPlaceIndex(stops = [], routes = []) {
  const map = new Map(); // normalized pattern -> canonical place name

  const register = (pattern, canonical) => {
    const pNorm = normalizeText(pattern);
    if (pNorm.length < 2) return;
    if (!map.has(pNorm)) map.set(pNorm, canonical);
  };

  for (const entry of multilingualPlaceAliases) {
    register(entry.canonical, entry.canonical);
    register(entry.city, entry.canonical);
    for (const alias of entry.aliases) {
      register(alias, entry.canonical);
    }
  }

  for (const stop of stops) {
    if (stop.name) register(stop.name, stop.name);
    if (stop.city) register(stop.city, stop.city);
    if (stop.mandal) register(stop.mandal, stop.mandal);
  }
  for (const route of routes) {
    if (route.origin) register(route.origin, route.origin);
    if (route.destination) register(route.destination, route.destination);
    for (const stopName of route.stops ?? []) register(stopName, stopName);
  }

  return [...map.entries()]
    .map(([pattern, canonical]) => ({ pattern, canonical }))
    .sort((a, b) => b.pattern.length - a.pattern.length);
}

export function extractMultilingualPlaces(message, placeIndex) {
  const lower = normalizeText(message);
  const found = [];
  for (const entry of placeIndex) {
    if (entry.pattern.length < 3) continue;
    const idx = lower.indexOf(entry.pattern);
    if (idx < 0) continue;
    const end = idx + entry.pattern.length;
    const charBefore = idx > 0 ? lower[idx - 1] : ' ';
    const charAfter = end < lower.length ? lower[end] : ' ';
    const isAsciiWord = /^[a-z0-9]/.test(entry.pattern);
    if (isAsciiWord && (/[a-z0-9]/i.test(charBefore) || /[a-z0-9]/i.test(charAfter))) {
      continue;
    }
    const canonicalNorm = normalizeText(entry.canonical);
    if (!found.some((item) => normalizeText(item.canonical) === canonicalNorm || (idx >= item.idx && idx < item.end))) {
      found.push({ canonical: entry.canonical, matched: entry.pattern, idx, end });
    }
  }
  return found.sort((a, b) => a.idx - b.idx);
}

function mergeStaticAndDbKnowledge(dbKnowledge = []) {
  const bySlug = new Map();
  for (const doc of staticKnowledgeDocs) {
    bySlug.set(doc.slug, {
      ...doc,
      sourceType: 'verified-knowledge',
      verificationLabel: doc.verified === false ? 'indicative' : 'verified',
    });
  }
  for (const dbDoc of dbKnowledge) {
    if (!dbDoc?.slug) continue;
    const existing = bySlug.get(dbDoc.slug);
    if (!existing) {
      bySlug.set(dbDoc.slug, {
        ...dbDoc,
        sourceType: 'verified-knowledge',
        verificationLabel: dbDoc.verified === false ? 'indicative' : 'verified',
      });
    } else {
      // Preserve enriched multilingual keywords/transliterations/actions from static knowledge
      // while allowing DB updates to content/title/tags when present.
      bySlug.set(dbDoc.slug, {
        ...existing,
        ...dbDoc,
        tags: [...new Set([...(existing.tags ?? []), ...(dbDoc.tags ?? [])])],
        transliterations: [...new Set([...(existing.transliterations ?? []), ...(dbDoc.transliterations ?? [])])],
        keywords: [...new Set([...(existing.keywords ?? []), ...(dbDoc.keywords ?? [])])],
        actions: dbDoc.actions?.length ? dbDoc.actions : existing.actions,
        intent: dbDoc.intent || existing.intent,
        priority: dbDoc.priority ?? existing.priority,
        sourceType: 'verified-knowledge',
        verificationLabel: (dbDoc.verified ?? existing.verified) ? 'verified' : 'indicative',
      });
    }
  }
  return [...bySlug.values()];
}

function buildDynamicTransportDocs({ routes = [], stops = [], depots = [] } = {}) {
  const docs = [];
  const paderuCodes = new Set(paderuRoutes.map((r) => r.code));

  for (const route of routes) {
    if (!route?.code) continue;
    const isPaderu = paderuCodes.has(route.code);
    const fareText = route.indicativeFareInr?.min != null
      ? `Indicative fare band: Rs ${route.indicativeFareInr.min}-${route.indicativeFareInr.max ?? route.indicativeFareInr.min} (unverified).`
      : 'Official fare not bundled; check apsrtconline.in.';
    const hasVerifiedTimetable = Array.isArray(route.timetables) && route.timetables.some((t) => t.verified);

    docs.push({
      _id: `rag-route-${route.code}`,
      slug: `route-${normalizeText(route.code)}`,
      category: isPaderu ? 'paderu' : 'routes',
      intent: 'route_lookup',
      priority: isPaderu ? 7 : 5,
      title: `${route.name} (${route.code})`,
      content: `${route.origin} to ${route.destination} via ${(route.via ?? []).join(', ') || (route.stops ?? []).join(' -> ')}. Service types: ${(route.busTypes ?? [route.serviceType]).filter(Boolean).join(', ')}. Approximate distance: ${route.distanceKm ?? 'N/A'} km, ~${route.estimatedDurationMins ?? 'N/A'} mins.${route.isGhat ? ' Ghat corridor.' : ''} ${route.operatingWindowNote || ''} ${fareText}`.trim(),
      tags: [route.code, route.origin, route.destination, ...(route.stops ?? []), ...(route.busTypes ?? []), route.isGhat ? 'ghat' : 'highway'],
      transliterations: [],
      keywords: [route.serviceType || '', route.depotName || ''],
      actions: [{ label: `Search ${route.origin} → ${route.destination}`, path: `/passenger/routes?from=${encodeURIComponent(route.origin)}&to=${encodeURIComponent(route.destination)}` }],
      sourceUrl: isPaderu ? verifiedOfficialLinks.apsrtcHome : '',
      verified: isPaderu || hasVerifiedTimetable,
      language: 'en',
      sourceType: isPaderu ? 'paderu-corridor' : 'demo-route',
      verificationLabel: isPaderu ? 'indicative' : (hasVerifiedTimetable ? 'verified' : 'demo-simulated'),
    });
  }

  for (const depot of depots) {
    if (!depot?.code) continue;
    docs.push({
      _id: `rag-depot-${depot.code}`,
      slug: `depot-${normalizeText(depot.code)}`,
      category: 'depots',
      intent: 'depot_contacts',
      priority: 7,
      title: `${depot.name} (${depot.code})`,
      content: `${depot.name} in ${depot.district} district (${depot.address}). Enquiry phone(s): ${(depot.enquiryPhones ?? [depot.phone]).filter(Boolean).join(' / ')}. Email: ${depot.email || 'customercare@apsrtconline.in'}.`,
      tags: [depot.code, depot.name, depot.district, depot.region || '', ...(depot.enquiryPhones ?? [])],
      transliterations: ['depot', 'enquiry', 'phone'],
      keywords: [depot.email || ''],
      actions: [{ label: 'View Station Guide', path: '/passenger/station-guide' }],
      sourceUrl: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      language: 'en',
      sourceType: 'depot-directory',
      verificationLabel: 'verified',
    });
  }

  for (const stop of stops) {
    if (!stop?.isHub && !stop?.enquiryPhone) continue;
    const isVerifiedTown = stop.dataLabel === 'verified-town-stop';
    docs.push({
      _id: `rag-stop-${stop.code}`,
      slug: `stop-${normalizeText(stop.code)}`,
      category: 'stops',
      intent: 'stop_lookup',
      priority: 6,
      title: `${stop.name} (${stop.code})`,
      content: `${stop.name} in ${stop.city}${stop.mandal ? `, ${stop.mandal} mandal` : ''}${stop.district ? `, ${stop.district} district` : ''}. Serves routes: ${(stop.routeCodes ?? []).join(', ') || 'local'}.${stop.enquiryPhone ? ` Enquiry: ${stop.enquiryPhone}.` : ''}${stop.facilities?.length ? ` Facilities: ${stop.facilities.join(', ')}.` : ''}${stop.accessibilityFeatures?.length ? ` Accessibility: ${stop.accessibilityFeatures.join(', ')}.` : ''}`,
      tags: [stop.code, stop.name, stop.city, stop.mandal || '', stop.district || '', ...(stop.routeCodes ?? [])],
      transliterations: ['stop', 'station', 'bus stand'],
      keywords: [...(stop.facilities ?? []), ...(stop.accessibilityFeatures ?? [])],
      actions: [{ label: `Explore ${stop.city}`, path: `/passenger/stops?q=${encodeURIComponent(stop.city || stop.name)}` }],
      sourceUrl: isVerifiedTown ? verifiedOfficialLinks.apsrtcHome : '',
      verified: isVerifiedTown,
      language: 'en',
      sourceType: 'demo-stop',
      verificationLabel: isVerifiedTown ? 'verified' : 'demo-simulated',
    });
  }

  // Ensure Paderu hub recommendations are also searchable if depots wasn't passed
  if (!depots.some((d) => d.code === paderuDepot.code)) {
    docs.push({
      _id: 'rag-depot-pdr-fallback',
      slug: 'depot-pdr-summary',
      category: 'paderu',
      intent: 'depot_contacts',
      priority: 8,
      title: `${paderuDepot.name} (${paderuDepot.code})`,
      content: `${paderuDepot.address}. Manager: ${paderuDepot.managerPhone} (${paderuDepot.email}). Enquiry: ${paderuDepot.enquiryPhones.join(' / ')}. ${paderuNetwork.unverifiedMandalsNote}`,
      tags: ['paderu', 'pdr', 'asr', 'depot', ...paderuDepot.enquiryPhones, paderuDepot.email],
      transliterations: ['paderu', 'depot', 'enquiry'],
      keywords: paderuDepot.jurisdictionMandals,
      actions: [{ label: 'Open Paderu Station Guide', path: '/passenger/station-guide' }],
      sourceUrl: verifiedOfficialLinks.apsrtcHome,
      verified: true,
      language: 'en',
      sourceType: 'depot-directory',
      verificationLabel: 'verified',
    });
  }

  return docs;
}

export function buildRagCorpus({ dbKnowledge = [], routes = [], stops = [], depots = [] } = {}) {
  const staticDocs = mergeStaticAndDbKnowledge(dbKnowledge);
  const dynamicDocs = buildDynamicTransportDocs({ routes, stops, depots });
  const seenSlugs = new Set();
  const corpus = [];

  for (const doc of [...staticDocs, ...dynamicDocs]) {
    if (!doc?.slug || seenSlugs.has(doc.slug)) continue;
    seenSlugs.add(doc.slug);
    corpus.push(doc);
  }
  return corpus;
}

function indexCorpusDoc(doc) {
  const titleTokens = tokenizeText(doc.title, { removeStopwords: true });
  const tagText = [
    ...(doc.tags ?? []),
    ...(doc.keywords ?? []),
    ...(doc.transliterations ?? []),
  ].join(' ');
  const tagTokens = tokenizeText(tagText, { removeStopwords: false });
  const metaTokens = tokenizeText(`${doc.category ?? ''} ${doc.intent ?? ''}`, { removeStopwords: false });
  const contentTokens = tokenizeText(doc.content, { removeStopwords: true });

  const weightedFreq = new Map();
  const addTokens = (tokens, weight) => {
    for (const token of tokens) {
      weightedFreq.set(token, (weightedFreq.get(token) ?? 0) + weight);
    }
  };

  addTokens(titleTokens, 3.0);
  addTokens(tagTokens, 2.8);
  addTokens(metaTokens, 2.4);
  addTokens(contentTokens, 1.0);

  const weightedLength =
    titleTokens.length * 3.0 +
    tagTokens.length * 2.8 +
    metaTokens.length * 2.4 +
    contentTokens.length * 1.0;

  return {
    doc,
    weightedFreq,
    weightedLength: Math.max(1, weightedLength),
    titleLower: normalizeText(doc.title),
    allTokensSet: new Set(weightedFreq.keys()),
  };
}

function findTermFreq(indexedDoc, term) {
  const direct = indexedDoc.weightedFreq.get(term);
  if (direct) return direct;
  // Allow prefix/stem match only for longer Latin tokens or non-ASCII script tokens
  const isLongOrUnicode = term.length >= 5 || /[^\u0000-\u007F]/.test(term);
  if (!isLongOrUnicode) return 0;

  let best = 0;
  for (const [docToken, freq] of indexedDoc.weightedFreq.entries()) {
    if (docToken.length >= 4 && (docToken.startsWith(term) || term.startsWith(docToken))) {
      best = Math.max(best, freq * 0.7);
    }
  }
  return best;
}

export function retrieveKnowledge({
  query,
  dbKnowledge = [],
  routes = [],
  stops = [],
  depots = [],
  preferredLanguage = 'auto',
  category = null,
  topK = 4,
  minScore = 1.25,
} = {}) {
  const cleanQuery = String(query ?? '').trim();
  const languageInfo = detectLanguage(cleanQuery, preferredLanguage);
  const queryTokens = tokenizeText(cleanQuery, { removeStopwords: true });
  const { exactTokens, expandedTokens } = expandQueryTokens(queryTokens);

  const corpus = buildRagCorpus({ dbKnowledge, routes, stops, depots });
  const filteredCorpus = category
    ? corpus.filter((doc) => normalizeText(doc.category) === normalizeText(category))
    : corpus;

  const indexed = filteredCorpus.map(indexCorpusDoc);
  const N = Math.max(1, indexed.length);
  const avgdl = indexed.reduce((sum, item) => sum + item.weightedLength, 0) / N;

  const allQueryTerms = [
    ...exactTokens.map((t) => ({ term: t, weight: 1.0 })),
    ...expandedTokens.map((t) => ({ term: t, weight: 0.65 })),
  ];

  // Compute document frequencies
  const dfMap = new Map();
  for (const { term } of allQueryTerms) {
    if (dfMap.has(term)) continue;
    let df = 0;
    for (const item of indexed) {
      if (findTermFreq(item, term) > 0) df += 1;
    }
    dfMap.set(term, df);
  }

  const k1 = 1.2;
  const b = 0.65;
  const queryLower = normalizeText(cleanQuery);

  const scored = [];
  for (const item of indexed) {
    let score = 0;
    const matchedTerms = [];

    for (const { term, weight } of allQueryTerms) {
      const wtf = findTermFreq(item, term);
      if (wtf <= 0) continue;
      const df = dfMap.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const bm25 = idf * ((wtf * (k1 + 1)) / (wtf + k1 * (1 - b + b * (item.weightedLength / avgdl))));
      score += bm25 * weight;
      if (weight === 1.0) matchedTerms.push(term);
    }

    if (score <= 0) continue;

    // Small boosts for category exact mention, language match, and curated verified knowledge priority
    if (item.doc.category && queryLower.includes(normalizeText(item.doc.category))) {
      score += 1.0;
    }
    if (item.doc.language === languageInfo.baseLanguage) {
      score += 1.2;
    }
    if (
      item.doc.category === 'multilingual' &&
      languageInfo.language === 'en' &&
      !/\b(telugu|hindi|hinglish|phrase|phrases|translate|translation|language)\b/i.test(queryLower)
    ) {
      score *= 0.25;
    }
    if (item.doc.sourceType === 'verified-knowledge') {
      score += Math.min(0.6, (item.doc.priority ?? 5) * 0.05);
    }

    if (score >= minScore) {
      scored.push({
        doc: item.doc,
        score: Math.round(score * 100) / 100,
        matchedTerms: [...new Set(matchedTerms)],
        sourceType: item.doc.sourceType ?? 'verified-knowledge',
        verified: Boolean(item.doc.verified),
        verificationLabel: item.doc.verificationLabel ?? (item.doc.verified ? 'verified' : 'demo-simulated'),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.doc.priority ?? 0) - (a.doc.priority ?? 0));

  return {
    results: scored.slice(0, topK),
    detectedLanguage: languageInfo.language,
    languageInfo,
    queryTokens,
    expandedTerms: expandedTokens,
    corpusSize: indexed.length,
  };
}

export function getMultilingualPhrases(language, topic = null) {
  const isHindi = language === 'hi' || language === 'hi-en';
  const isTelugu = language === 'te' || language === 'te-en';
  const pool = isHindi ? hindiPhrases : isTelugu ? teluguPhrases : [];
  if (!pool.length) return [];
  if (!topic) return pool.slice(0, 3);

  const normTopic = normalizeText(topic);
  const matching = pool.filter((item) => normTopic.includes(item.topic) || item.topic.includes(normTopic));
  const rest = pool.filter((item) => !matching.includes(item));
  return [...matching, ...rest].slice(0, 3);
}

export function asksForUnverifiedSchedule(message) {
  const text = String(message ?? '');
  return /\b(exact|oprs|4-digit|four digit|service number|service no|seat availability|seats left|available seats|departure time|timings at|what time does|first bus at|last bus at|fare table|exact fare)\b/i.test(text) ||
    /(ఖచ్చితమైన|సర్వీస్ నంబర్|ఖాళీ సీట్లు|సమయ పట్టిక|ఎన్ని గంటలకు|पहली बस कितने बजे|आखिरी बस|सही समय|सर्विस नंबर|सीट उपलब्ध|कितनी सीट खाली|kitni seat khali|exact time)/i.test(text);
}

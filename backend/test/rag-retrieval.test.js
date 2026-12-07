import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../src/data/demo.data.js';
import {
  asksForUnverifiedSchedule,
  buildMultilingualPlaceIndex,
  detectLanguage,
  extractMultilingualPlaces,
  getMultilingualPhrases,
  resolveCanonicalPlace,
  retrieveKnowledge,
} from '../src/services/ragRetrieval.service.js';

test('detectLanguage identifies English, Telugu script, te-en, Hindi Devanagari, and hi-en accurately', () => {
  assert.equal(detectLanguage('How do I book a ticket from Paderu to Vizag?').language, 'en');
  assert.equal(detectLanguage('పాడేరు నుండి విశాఖపట్నం బస్సు ఎప్పుడు?').language, 'te');
  assert.equal(detectLanguage('Paderu nundi Visakhapatnam bussu eppudu?').language, 'te-en');
  assert.equal(detectLanguage('पाडेरू से विशाखापत्तनम बस कब जाएगी?').language, 'hi');
  assert.equal(detectLanguage('Paderu se Visakhapatnam bas kab milegi?').language, 'hi-en');
  assert.equal(detectLanguage('Help me', 'hi').language, 'hi');
});

test('multilingual place extraction resolves Telugu Unicode, Hindi Devanagari, and abbreviations', () => {
  const index = buildMultilingualPlaceIndex(demoData.stops, demoData.routes);

  assert.equal(resolveCanonicalPlace('vizag'), 'RTC Complex');
  assert.equal(resolveCanonicalPlace('పాడేరు'), 'Paderu Bus Station');
  assert.equal(resolveCanonicalPlace('पाडेरू'), 'Paderu Bus Station');

  const tePlaces = extractMultilingualPlaces('పాడేరు నుండి విశాఖపట్నం బస్సు', index);
  assert.ok(tePlaces.some((p) => /Paderu/i.test(p.canonical)));
  assert.ok(tePlaces.some((p) => /Visakhapatnam|RTC Complex/i.test(p.canonical)));

  const hiPlaces = extractMultilingualPlaces('पाडेरू से अरकू बस का किराया', index);
  assert.ok(hiPlaces.some((p) => /Paderu/i.test(p.canonical)));
  assert.ok(hiPlaces.some((p) => /Araku/i.test(p.canonical)));
});

test('retrieveKnowledge grounds EN/TE/HI transport topics and returns 0 hits for out-of-scope corridors', () => {
  const luggageRes = retrieveKnowledge({
    query: 'What is the luggage limit and lost bag procedure?',
    routes: demoData.routes,
    stops: demoData.stops,
    depots: demoData.depots,
  });
  assert.ok(luggageRes.results.length >= 1);
  assert.ok(luggageRes.results.some((r) => ['luggage', 'lost_found'].includes(r.doc.category)));
  assert.ok(luggageRes.results.every((r) => typeof r.verified === 'boolean' && r.sourceType));

  const teRes = retrieveKnowledge({
    query: 'పాడేరు డిపో ఫోన్ నంబర్',
    routes: demoData.routes,
    stops: demoData.stops,
    depots: demoData.depots,
  });
  assert.equal(teRes.detectedLanguage, 'te');
  assert.ok(teRes.results.length >= 1);

  const hiRes = retrieveKnowledge({
    query: 'टिकट रद्द करने पर रिफंड कब मिलेगा?',
    routes: demoData.routes,
    stops: demoData.stops,
    depots: demoData.depots,
  });
  assert.equal(hiRes.detectedLanguage, 'hi');
  assert.ok(hiRes.results.length >= 1);

  const outOfScope = retrieveKnowledge({
    query: 'Delhi to Mumbai airline flight',
    routes: [],
    stops: [],
    depots: [],
  });
  assert.equal(outOfScope.results.length, 0);
});

test('asksForUnverifiedSchedule flags EN, TE, and HI exact timing/seat/OPRS number requests', () => {
  assert.equal(asksForUnverifiedSchedule('Give me exact 4-digit OPRS service number'), true);
  assert.equal(asksForUnverifiedSchedule('ఖచ్చితమైన సర్వీస్ నంబర్ చెప్పండి'), true);
  assert.equal(asksForUnverifiedSchedule('पहली बस कितने बजे जाएगी और कितनी सीट खाली है?'), true);
  assert.equal(asksForUnverifiedSchedule('What is the luggage limit?'), false);

  assert.equal(getMultilingualPhrases('hi', 'fare').length, 3);
  assert.equal(getMultilingualPhrases('te-en', 'delay').length, 3);
  assert.equal(getMultilingualPhrases('en').length, 0);
});

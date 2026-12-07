import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  BusFront,
  CheckCircle2,
  ExternalLink,
  Languages,
  LoaderCircle,
  MapPin,
  RotateCcw,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import MapShell, { describeFreshness, describeGpsSource } from '../../components/MapShell.jsx';
import { sendAiChat } from '../../lib/api.js';

const LANGUAGE_OPTIONS = [
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'te', label: 'తెలుగు' },
  { id: 'hi', label: 'हिन्दी' },
];

const starterPrompts = [
  'Where is my Paderu to Visakhapatnam bus?',
  'I missed my bus from Paderu to Guntur. What are my options?',
  'My bus broke down between Paderu and Visakhapatnam',
  'Submit a complaint against the conductor for overcharging',
  'పాడేరు నుండి విశాఖపట్నం బస్సు వివరాలు మరియు ట్రాకింగ్',
  'पाडेरू से विशाखापत्तनम बस का किराया कितना है?',
  'What is the exact 4-digit OPRS service number and seat count for Paderu?',
];

const initialMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Namaskaram! Ask me in English, తెలుగు (Telugu), or हिन्दी (Hindi) about APSRTC routes, Paderu ghat corridors, Google road distances, live/simulated GPS bus locations, missed connections, breakdowns, 50 kg luggage rules, lost & found, ticket refunds, complaints, or emergency SOS.\n\nAll answers are grounded in verified APSRTC references and live system feeds — I never invent unpublished schedules or claim a complaint/SOS was submitted unless you submit the form.',
  detectedLanguage: 'en',
  citations: [
    {
      title: 'APSRTC Official Portal & 24/7 Helpline (149)',
      source: 'https://apsrtc.ap.gov.in/',
      verified: true,
      url: 'https://apsrtc.ap.gov.in/',
    },
  ],
  suggestedActions: [
    { label: 'Search Routes', path: '/passenger/routes' },
    { label: 'Live Bus Tracking', path: '/passenger/tracking' },
    { label: 'Paderu Station Guide', path: '/passenger/station-guide' },
  ],
  grounded: true,
};

function gpsBadgeClass(trackingStatus) {
  if (trackingStatus === 'live') return 'gps-badge gps-live';
  if (trackingStatus === 'aging') return 'gps-badge gps-aging';
  if (trackingStatus === 'stale') return 'gps-badge gps-stale';
  if (trackingStatus === 'unavailable') return 'gps-badge gps-unavailable';
  return 'gps-badge gps-simulated';
}

function languageBadgeLabel(code) {
  if (code === 'te') return 'తెలుగు';
  if (code === 'te-en') return 'EN + తెలుగు';
  if (code === 'hi') return 'हिन्दी';
  if (code === 'hi-en') return 'EN + हिन्दी';
  return 'EN';
}

export default function AiAssistant() {
  const [params] = useSearchParams();
  const [messages, setMessages] = useState([initialMessage]);
  const [input, setInput] = useState('');
  const [language, setLanguage] = useState('auto');
  const [fromContext, setFromContext] = useState(params.get('from') || '');
  const [toContext, setToContext] = useState(params.get('to') || '');
  const [convContext, setConvContext] = useState(() => ({
    ...(params.get('from') ? { from: params.get('from') } : {}),
    ...(params.get('to') ? { to: params.get('to') } : {}),
    ...(params.get('busId') ? { busId: params.get('busId') } : {}),
    ...(params.get('routeCode') ? { routeCode: params.get('routeCode') } : {}),
    ...(params.get('stopCode') ? { stopCode: params.get('stopCode') } : {}),
  }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);
  const autoPromptRanRef = useRef(false);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, sending]);

  async function askQuestion(questionText, overrideContext = null) {
    const clean = String(questionText ?? '').trim();
    if (!clean || sending) return;
    setError('');

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && String(m.text ?? '').trim())
      .slice(-10)
      .map((m) => ({ role: m.role, text: String(m.text).trim().slice(0, 4000) }));

    const userMsg = { id: `user-${Date.now()}`, role: 'user', text: clean };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const rawContext = {
        ...convContext,
        ...(overrideContext ?? {}),
        ...(fromContext.trim() ? { from: fromContext.trim() } : {}),
        ...(toContext.trim() ? { to: toContext.trim() } : {}),
        role: 'passenger',
      };
      const mergedContext = Object.fromEntries(
        Object.entries(rawContext).filter(([, value]) => typeof value === 'string' && value.trim().length > 0),
      );

      const response = await sendAiChat({
        message: clean,
        language,
        history: historyPayload,
        context: mergedContext,
      });
      const data = response?.data ?? {};

      if (data.updatedContext) {
        setConvContext(data.updatedContext);
        if (data.updatedContext.from && !fromContext) setFromContext(data.updatedContext.from);
        if (data.updatedContext.to && !toContext) setToContext(data.updatedContext.to);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'No grounded answer could be generated.',
          detectedLanguage: data.detectedLanguage || 'en',
          intent: data.intent || '',
          troubleshootingStep: data.troubleshootingStep || null,
          clarifyingQuestions: data.clarifyingQuestions ?? [],
          cards: data.cards ?? { journeys: [], buses: [], mapPreview: null },
          citations: data.citations ?? [],
          suggestedActions: data.suggestedActions ?? [],
          grounded: data.grounded !== false,
          llmProvider: data.llmProvider || 'local-rag',
          unverifiedNotice: data.unverifiedNotice || '',
        },
      ]);
    } catch (requestError) {
      setError(requestError.message || 'Unable to reach AI Assistant backend.');
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    const initialPrompt = params.get('prompt');
    if (initialPrompt && !autoPromptRanRef.current) {
      autoPromptRanRef.current = true;
      void askQuestion(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetConversation() {
    setMessages([initialMessage]);
    setConvContext({});
    setFromContext('');
    setToContext('');
    setError('');
  }

  function handleSubmit(event) {
    event.preventDefault();
    void askQuestion(input);
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            GROUNDED MULTILINGUAL AI ASSISTANT
          </div>
          <h1>APSRTC Smart Travel Assistant</h1>
          <p>
            Multi-turn guidance in English, తెలుగు, and हिन्दी with live GPS status, road distances, and troubleshooting checklists.
          </p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button button-secondary" onClick={resetConversation} disabled={sending}>
            <RotateCcw size={14} /> Reset chat
          </button>
          <Link className="button button-secondary" to="/passenger/assistance">
            Journey Assistance <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      <div className="demo-banner">
        <div className="demo-banner-icon">
          <ShieldCheck size={16} />
        </div>
        <div>
          <strong>Anti-hallucination &amp; truthfulness safeguards active</strong>
          <span>
            Unverified OPRS 4-digit service numbers, exact timetables, and live seats are never invented. Complaints and SOS alerts require submitting the dedicated form.
          </span>
        </div>
      </div>

      <section className="panel" style={{ padding: 18, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="nearby-stop-icon">
              <Bot size={16} />
            </span>
            <div>
              <strong style={{ fontSize: 12, color: '#203743', display: 'block' }}>
                Ask in English, తెలుగు, or हिन्दी
              </strong>
              <small style={{ fontSize: 9, color: '#829098' }}>
                Multi-turn context remembers your route &amp; bus ({convContext.from || convContext.to ? `${convContext.from || '?'} → ${convContext.to || '?'}` : 'no active route'})
              </small>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 9, fontWeight: 700, color: '#5c727a', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Languages size={12} /> Language:
            </span>
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                className={language === opt.id ? 'button button-primary' : 'button button-secondary'}
                style={{ height: 28, padding: '0 9px', fontSize: 9 }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            aria-label="Origin context"
            value={fromContext}
            onChange={(e) => setFromContext(e.target.value)}
            placeholder="From (optional, e.g. Paderu)"
            style={{ flex: '1 1 180px', height: 32, border: '1px solid #e2e9eb', borderRadius: 6, padding: '0 9px', fontSize: 10 }}
          />
          <input
            aria-label="Destination context"
            value={toContext}
            onChange={(e) => setToContext(e.target.value)}
            placeholder="To (optional, e.g. Visakhapatnam)"
            style={{ flex: '1 1 180px', height: 32, border: '1px solid #e2e9eb', borderRadius: 6, padding: '0 9px', fontSize: 10 }}
          />
          {(convContext.busId || convContext.routeCode) && (
            <span className="map-provider-badge">
              Context: {convContext.routeCode || convContext.busId}
            </span>
          )}
        </div>

        <div className="ai-quick-chips">
          {starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="ai-quick-chip"
              onClick={() => void askQuestion(prompt)}
              disabled={sending}
            >
              {prompt}
            </button>
          ))}
        </div>

        <div
          style={{
            border: '1px solid #e8eef0',
            borderRadius: 10,
            background: '#f9fbfc',
            padding: 14,
            maxHeight: 540,
            overflowY: 'auto',
            display: 'grid',
            gap: 12,
          }}
        >
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const journeys = msg.cards?.journeys ?? [];
            const buses = msg.cards?.buses ?? [];
            const mapPreview = msg.cards?.mapPreview ?? null;

            return (
              <div
                key={msg.id}
                style={{
                  justifySelf: isUser ? 'end' : 'start',
                  maxWidth: isUser ? '80%' : '95%',
                  background: isUser ? '#173a4b' : '#fff',
                  color: isUser ? '#fff' : '#253d48',
                  border: isUser ? 'none' : '1px solid #e4ecee',
                  borderRadius: 10,
                  padding: '11px 13px',
                  boxShadow: isUser ? 'none' : '0 2px 8px #14314208',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 5, fontSize: 9, fontWeight: 700, opacity: isUser ? 0.85 : 1, color: isUser ? '#b7e1da' : '#0b8e7e' }}>
                  {isUser ? 'YOU' : <><Sparkles size={12} /> {msg.llmProvider === 'gemini' ? 'GEMINI GROUNDED' : 'GROUNDED ASSISTANT'}</>}
                  {!isUser && msg.detectedLanguage && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: '#eef7f5', color: '#0d8273', padding: '2px 6px', borderRadius: 10 }}>
                      <Languages size={10} /> {languageBadgeLabel(msg.detectedLanguage)}
                    </span>
                  )}
                  {!isUser && msg.intent && (
                    <span style={{ background: '#f2f5f7', color: '#536b75', padding: '2px 6px', borderRadius: 10, fontSize: 8 }}>
                      {msg.intent.replaceAll('_', ' ').toUpperCase()}
                    </span>
                  )}
                </div>

                <div style={{ fontSize: 11, lineHeight: 1.65, whiteSpace: 'pre-line' }}>{msg.text}</div>

                {msg.troubleshootingStep && (
                  <div style={{ marginTop: 9, padding: '9px 11px', borderRadius: 8, background: '#f5f9fa', border: '1px solid #dde8ec' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 5 }}>
                      <strong style={{ fontSize: 10, color: '#1b3a47' }}>{msg.troubleshootingStep.stepTitle}</strong>
                      {msg.troubleshootingStep.submitted === false && (
                        <span className="gps-badge gps-aging">Not submitted via chat</span>
                      )}
                    </div>
                    <ol style={{ margin: 0, paddingLeft: 16, fontSize: 10, color: '#395560', display: 'grid', gap: 3 }}>
                      {(msg.troubleshootingStep.steps ?? []).map((stepText, idx) => (
                        <li key={idx}>{stepText}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {journeys.length > 0 && (
                  <div className="ai-inline-cards">
                    {journeys.map((j, idx) => (
                      <div className="ai-inline-card" key={`${j.routeCode}-${idx}`}>
                        <div className="ai-inline-card-head">
                          <strong>
                            <Route size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                            {j.from} → {j.to} ({j.routeCode || 'Connecting'})
                          </strong>
                          {j.roadDistanceKm && (
                            <span className="road-distance-pill">
                              {j.roadDistanceKm} km · {j.distanceSource}
                            </span>
                          )}
                        </div>
                        <small>
                          {j.transferCount === 0 ? 'Direct corridor' : `${j.transferCount} transfer via ${j.transferStop}`} · ~{j.durationMins} min
                          {j.transferWaitMins ? ` (incl. ~${j.transferWaitMins} min ${j.waitBasis} wait)` : ''}
                          {j.indicativeFareInr?.min ? ` · Indicative ₹${j.indicativeFareInr.min}–₹${j.indicativeFareInr.max}` : ''}
                        </small>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 3 }}>
                          <Link className="button button-secondary" style={{ height: 26, fontSize: 9, padding: '0 8px' }} to={j.plannerPath}>
                            Open in Journey Planner <ArrowRight size={11} />
                          </Link>
                          {j.activeBus?.busId && (
                            <Link className="button button-primary" style={{ height: 26, fontSize: 9, padding: '0 8px' }} to={`/passenger/tracking?busId=${encodeURIComponent(j.activeBus.busId)}`}>
                              Track {j.activeBus.busNumber}
                            </Link>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {buses.length > 0 && (
                  <div className="ai-inline-cards">
                    {buses.map((b) => (
                      <div className="ai-inline-card" key={b.busId}>
                        <div className="ai-inline-card-head">
                          <strong>
                            <BusFront size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                            {b.busNumber} {b.serviceNumber ? `· Svc ${b.serviceNumber}` : ''} ({b.routeCode})
                          </strong>
                          <span className={gpsBadgeClass(b.trackingStatus)}>
                            {describeGpsSource(b.gpsSource)} · {describeFreshness(b.trackingStatus)}
                          </span>
                        </div>
                        <small>
                          {b.trackingStatus === 'unavailable'
                            ? 'Live GPS signal expired/unavailable — cannot confirm exact position.'
                            : `Speed: ${b.speedKph} km/h${b.nextStop ? ` · Next: ${b.nextStop}` : ''}${b.etaMinutes != null ? ` · ETA ~${b.etaMinutes} min` : b.stopped ? ' · Stopped' : ''}${b.gpsAccuracyMeters != null ? ` · ±${b.gpsAccuracyMeters}m` : ''}`}
                        </small>
                        {b.location && b.trackingStatus !== 'unavailable' && (
                          <small>
                            Coords: {b.location.lat}, {b.location.lng}
                            {b.lastGpsAt ? ` · Last fix: ${new Date(b.lastGpsAt).toLocaleTimeString()}` : ''}
                          </small>
                        )}
                        <div style={{ display: 'flex', gap: 6, marginTop: 3 }}>
                          <Link className="button button-primary" style={{ height: 26, fontSize: 9, padding: '0 8px' }} to={b.trackingPath}>
                            Track Bus Live <ArrowRight size={11} />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {mapPreview && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ fontSize: 9, fontWeight: 700, color: '#395560', marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <MapPin size={12} style={{ color: '#0d9584' }} /> Map Preview · {mapPreview.title}
                    </div>
                    <MapShell
                      stops={mapPreview.stops}
                      buses={mapPreview.buses}
                      polylines={mapPreview.polylines}
                      center={mapPreview.center}
                      height="210px"
                      tag="auto"
                    />
                  </div>
                )}

                {msg.clarifyingQuestions?.length > 0 && (
                  <div style={{ marginTop: 9 }}>
                    <small style={{ display: 'block', fontSize: 9, fontWeight: 700, color: '#45606b', marginBottom: 5 }}>
                      Clarify to narrow this down:
                    </small>
                    <div className="ai-quick-chips">
                      {msg.clarifyingQuestions.map((cq) => (
                        <button
                          key={cq.prompt}
                          type="button"
                          className="ai-quick-chip"
                          disabled={sending}
                          onClick={() => void askQuestion(cq.prompt)}
                        >
                          {cq.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {msg.unverifiedNotice && (
                  <div style={{ marginTop: 8, padding: '6px 8px', borderRadius: 6, background: '#fff9ed', border: '1px solid #f0e2c3', color: '#846229', fontSize: 9, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={12} />
                    <span>{msg.unverifiedNotice}</span>
                  </div>
                )}

                {msg.citations?.length > 0 && (
                  <div style={{ marginTop: 9, paddingTop: 8, borderTop: '1px solid #edf2f3', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {msg.citations.map((cit, idx) => (
                      <span
                        key={`${cit.title}-${idx}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 8,
                          padding: '3px 7px',
                          borderRadius: 12,
                          background: cit.verified ? '#eaf7ef' : '#fff6e7',
                          color: cit.verified ? '#197b55' : '#9c6e26',
                          border: `1px solid ${cit.verified ? '#cdebd8' : '#f1dfb9'}`,
                          fontWeight: 600,
                        }}
                      >
                        <CheckCircle2 size={10} />
                        {cit.title} · {cit.verified ? 'Verified' : 'Demo/Simulated'}
                        {cit.url && (
                          <a href={cit.url} target="_blank" rel="noreferrer" style={{ color: 'inherit', display: 'inline-flex' }} aria-label={`Open ${cit.title}`}>
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {msg.suggestedActions?.length > 0 && (
                  <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {msg.suggestedActions.map((action) => (
                      <Link
                        key={action.path}
                        to={action.path}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 9,
                          fontWeight: 700,
                          color: '#0b8c7c',
                          textDecoration: 'none',
                          background: '#f1f9f7',
                          border: '1px solid #cfe7e2',
                          borderRadius: 6,
                          padding: '4px 8px',
                        }}
                      >
                        {action.label} <ArrowRight size={11} />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="loading-row">
              <LoaderCircle size={15} className="spin" /> Checking grounded knowledge, road distances &amp; live GPS telemetry…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <div className="inline-alert error">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8 }}>
          <input
            aria-label="Ask APSRTC Assistant"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in English, తెలుగు, or हिन्दी about routes, live buses, lost bags, complaints, or SOS…"
            maxLength={1000}
            style={{
              flex: 1,
              minHeight: 38,
              border: '1px solid #d9e4e7',
              borderRadius: 8,
              padding: '0 12px',
              fontSize: 11,
              color: '#1f3742',
            }}
          />
          <button className="button button-primary" type="submit" disabled={sending || !input.trim()} style={{ height: 38, padding: '0 16px' }}>
            <Send size={14} /> Ask
          </button>
        </form>
      </section>
    </div>
  );
}

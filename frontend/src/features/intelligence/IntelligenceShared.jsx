import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, LogIn, RefreshCw, Sparkles } from 'lucide-react';
import { clearAuthSession, createDemoSession, fetchAuthStatus, loginAccount, onAuthChange, readActiveToken, readDemoToken } from '../../lib/api.js';

export const CHART_TOOLTIP_STYLE = {
  border: '1px solid #e7ecef',
  borderRadius: 10,
  fontSize: 11,
  boxShadow: '0 8px 24px #14314212',
};

export function useIntelligenceToken() {
  const [token, setToken] = useState(() => readActiveToken('intelligence') || readDemoToken('admin') || '');

  useEffect(() => {
    const sync = () => setToken(readActiveToken('intelligence') || readDemoToken('admin') || '');
    return onAuthChange(sync);
  }, []);

  async function signInDemo() {
    const session = await createDemoSession('intelligence');
    setToken(session.token);
    return session.token;
  }

  async function signInCredentials(email, password) {
    const session = await loginAccount({ email, password });
    const role = session?.user?.role;
    if (role && !['intelligence', 'admin'].includes(role)) {
      clearAuthSession(role);
      throw new Error(`Account role is "${role}", not "intelligence" or "admin".`);
    }
    setToken(session.token);
    return session.token;
  }

  return { token, signInDemo, signInCredentials };
}

export function IntelligenceHeader({ eyebrow = 'SMART INTELLIGENCE PORTAL', title, subtitle, onRefresh, loading, backTo = '/intelligence', backLabel = 'Intelligence Overview' }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">
          <span className="eyebrow-line" />
          {eyebrow}
        </div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="heading-actions">
        {backTo && (
          <Link className="button button-secondary" to={backTo} style={{ textDecoration: 'none', border: '1px solid #e2e9eb', background: '#fff', color: '#314c57' }}>
            <ArrowLeft size={14} /> {backLabel}
          </Link>
        )}
        {onRefresh && (
          <button type="button" className="button button-primary" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        )}
      </div>
    </div>
  );
}

export function IntelligenceDemoNotice({ notice }) {
  return (
    <div className="demo-banner">
      <div className="demo-banner-icon">
        <Sparkles size={16} />
      </div>
      <div>
        <strong>Demonstration intelligence &amp; simulated telemetry</strong>
        <span>
          {notice || 'Analytics and AI narratives are computed from local demonstration trips, incidents, and simulated GPS.'}
        </span>
      </div>
    </div>
  );
}

export function IntelligenceAuthPrompt({ onSignIn, error }) {
  const [busy, setBusy] = useState(false);
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [showCredentials, setShowCredentials] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => {
        const enabled = Boolean(res?.data?.demoAuthEnabled);
        setDemoAuthEnabled(enabled);
        setShowCredentials(!enabled);
      })
      .catch(() => {});
  }, []);

  async function handleSignIn() {
    setBusy(true);
    setLocalError('');
    try {
      await onSignIn();
    } catch (err) {
      setLocalError(err.message || 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCredentialLogin(event) {
    event.preventDefault();
    setBusy(true);
    setLocalError('');
    try {
      const session = await loginAccount({ email, password });
      const role = session?.user?.role;
      if (role && !['intelligence', 'admin'].includes(role)) {
        clearAuthSession(role);
        throw new Error(`Account role is "${role}", not "intelligence" or "admin".`);
      }
    } catch (err) {
      setLocalError(err.message || 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ marginBottom: 14 }}>
      <div className="login-callout" style={{ marginBottom: showCredentials ? 12 : 0 }}>
        <div>
          <strong>Sign in to Smart Intelligence workspace</strong>
          <span>
            {error || 'Operational AI insights and analytics require an Intelligence or Admin account.'}
          </span>
          {localError && <span style={{ color: '#a64e40' }}>{localError}</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {demoAuthEnabled && (
            <button type="button" className="button button-primary" onClick={() => void handleSignIn()} disabled={busy}>
              <LogIn size={15} /> {busy ? 'Signing in…' : 'Intelligence Demo Sign In'}
            </button>
          )}
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setShowCredentials((v) => !v)}
          >
            {showCredentials ? 'Hide email login' : 'Sign in with email'}
          </button>
        </div>
      </div>

      {showCredentials && (
        <form onSubmit={handleCredentialLogin} className="module-form" style={{ marginBottom: 0 }}>
          <label className="form-field">
            Staff email (Intelligence or Admin)
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="analyst@apsrtc-smart-track.app" />
          </label>
          <label className="form-field">
            Password
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
          </label>
          <button type="submit" className="button button-primary form-submit" disabled={busy}>
            <LogIn size={14} /> {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      )}
    </div>
  );
}

export function SeverityPill({ severity = 'low' }) {
  const map = {
    high: { cls: 'delayed', label: 'High' },
    medium: { cls: 'monitoring', label: 'Medium' },
    low: { cls: 'on-time', label: 'Low' },
  };
  const cfg = map[severity] ?? map.low;
  return (
    <span className={`status-pill ${cfg.cls}`}>
      <i />
      {cfg.label}
    </span>
  );
}

export function AiNarrativePanel({ title = 'AI Operational Narratives', narratives = [], generatedAt }) {
  return (
    <section className="panel" style={{ marginBottom: 15 }}>
      <div className="panel-heading" style={{ marginBottom: 10 }}>
        <div>
          <h2>{title}</h2>
          <p>Natural-language explanations grounded in current trips, fleet speeds, and incidents</p>
        </div>
        {generatedAt && (
          <span className="select-chip">
            Updated {new Date(generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
      </div>
      {narratives.length ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {narratives.map((line, index) => (
            <div
              key={index}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 8,
                background: '#f7fafb',
                border: '1px solid #ebf0f2',
                fontSize: 11,
                color: '#2c444f',
                lineHeight: 1.5,
              }}
            >
              <Sparkles size={14} style={{ color: '#0d9584', flex: 'none', marginTop: 2 }} />
              <span>{line}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <AlertTriangle size={18} />
          <strong>No AI narratives available yet</strong>
          <span>Sign in and refresh to compute insights from local telemetry.</span>
        </div>
      )}
    </section>
  );
}

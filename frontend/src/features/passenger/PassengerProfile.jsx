import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Bookmark,
  CheckCircle2,
  ClipboardList,
  LogIn,
  LogOut,
  Plus,
  Route,
  Save,
  Sparkles,
  TicketCheck,
  Trash2,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import {
  addSavedJourney,
  addSavedPassenger,
  apiRequest,
  createDemoSession,
  fetchAuthStatus,
  fetchPassengerMe,
  fetchStops,
  loginAccount,
  logoutAccount,
  onAuthChange,
  readActiveToken,
  readActiveUser,
  registerAccount,
  removeSavedJourney,
  removeSavedPassenger,
  updatePassengerMe,
} from '../../lib/api.js';

export default function PassengerProfile() {
  const [token, setToken] = useState(() => readActiveToken('passenger'));
  const [activeUser, setActiveUser] = useState(() => readActiveUser('passenger'));
  const [authTab, setAuthTab] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', phone: '', homeCity: '', password: '' });
  const [demoAuthEnabled, setDemoAuthEnabled] = useState(false);
  const [demoProfiles, setDemoProfiles] = useState([]);
  const [selectedDemoId, setSelectedDemoId] = useState('');

  const [profile, setProfile] = useState(null);
  const [complaintsCount, setComplaintsCount] = useState(0);
  const [routes, setRoutes] = useState([]);
  const [stops, setStops] = useState([]);

  const [editForm, setEditForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    homeCity: '',
    accessibilityNotes: '',
    favoriteRouteCodes: [],
    favoriteStops: [],
    notificationPreferences: { delayAlerts: true, boardingAlerts: true, serviceAdvisories: true },
  });

  const [coTraveller, setCoTraveller] = useState({ name: '', age: '', gender: 'prefer_not_to_say', concessionType: 'none' });
  const [savedJourney, setSavedJourney] = useState({ label: '', from: '', to: '', preferredBusType: '' });

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const syncAuth = useCallback(() => {
    setToken(readActiveToken('passenger'));
    setActiveUser(readActiveUser('passenger'));
  }, []);

  useEffect(() => {
    const unsub = onAuthChange(syncAuth);
    return unsub;
  }, [syncAuth]);

  useEffect(() => {
    Promise.all([
      apiRequest('/routes').catch(() => ({ data: [] })),
      fetchStops().catch(() => ({ data: [] })),
      fetchAuthStatus().catch(() => ({ data: { demoAuthEnabled: false } })),
      apiRequest('/auth/demo-profiles').catch(() => ({ data: { passengers: [] } })),
    ]).then(([routeRes, stopRes, statusRes, demoRes]) => {
      setRoutes(routeRes.data ?? []);
      setStops(stopRes.data ?? []);
      setDemoAuthEnabled(Boolean(statusRes?.data?.demoAuthEnabled));
      const profiles = demoRes?.data?.passengers ?? [];
      setDemoProfiles(profiles);
      if (profiles[0]?.id) setSelectedDemoId(profiles[0].id);
    });
  }, []);

  const loadProfile = useCallback(async () => {
    if (!token) {
      setProfile(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetchPassengerMe(token);
      const passenger = res?.data?.passenger;
      setComplaintsCount(res?.data?.complaints?.length ?? 0);
      if (passenger) {
        setProfile(passenger);
        setEditForm({
          displayName: passenger.displayName ?? '',
          email: passenger.email ?? '',
          phone: passenger.phone ?? '',
          homeCity: passenger.homeCity ?? '',
          accessibilityNotes: passenger.accessibilityNotes ?? '',
          favoriteRouteCodes: passenger.favoriteRouteCodes ?? [],
          favoriteStops: passenger.favoriteStops ?? [],
          notificationPreferences: {
            delayAlerts: passenger.notificationPreferences?.delayAlerts ?? true,
            boardingAlerts: passenger.notificationPreferences?.boardingAlerts ?? true,
            serviceAdvisories: passenger.notificationPreferences?.serviceAdvisories ?? true,
          },
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  async function handleLogin(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await loginAccount({ email: authForm.email, password: authForm.password });
      syncAuth();
      setNotice('Signed in to your passenger account.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await registerAccount({
        name: authForm.name,
        email: authForm.email,
        phone: authForm.phone,
        homeCity: authForm.homeCity,
        password: authForm.password,
        role: 'passenger',
      });
      syncAuth();
      setNotice('Passenger account created and signed in.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDemoSignIn() {
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await createDemoSession('passenger', selectedDemoId || undefined);
      syncAuth();
      setNotice('Signed in with a demonstration passenger profile.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    await logoutAccount('passenger');
    syncAuth();
    setProfile(null);
    setNotice('Signed out of the passenger workspace.');
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const { email: _ignoredEmail, ...patchPayload } = editForm;
      const res = await updatePassengerMe(patchPayload, token);
      if (res?.data) setProfile(res.data);
      setNotice('Profile and notification preferences saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function toggleFavoriteRoute(code) {
    setEditForm((prev) => ({
      ...prev,
      favoriteRouteCodes: prev.favoriteRouteCodes.includes(code)
        ? prev.favoriteRouteCodes.filter((item) => item !== code)
        : [...prev.favoriteRouteCodes, code],
    }));
  }

  function toggleFavoriteStop(code) {
    setEditForm((prev) => ({
      ...prev,
      favoriteStops: prev.favoriteStops.includes(code)
        ? prev.favoriteStops.filter((item) => item !== code)
        : [...prev.favoriteStops, code],
    }));
  }

  async function handleAddCoTraveller(event) {
    event.preventDefault();
    if (!coTraveller.name.trim()) return;
    setError('');
    setNotice('');
    try {
      const payload = {
        name: coTraveller.name.trim(),
        ...(coTraveller.age ? { age: Number(coTraveller.age) } : {}),
        gender: coTraveller.gender,
        concessionType: coTraveller.concessionType,
      };
      const res = await addSavedPassenger(payload, token);
      if (res?.passenger) {
        setProfile(res.passenger);
      } else {
        setProfile((prev) => ({
          ...prev,
          savedPassengers: [...(prev?.savedPassengers ?? []), res?.data ?? payload],
        }));
      }
      setCoTraveller({ name: '', age: '', gender: 'prefer_not_to_say', concessionType: 'none' });
      setNotice('Co-traveller saved to your passenger profile.');
      void loadProfile();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveCoTraveller(id) {
    setError('');
    try {
      await removeSavedPassenger(id, token);
      setNotice('Co-traveller removed.');
      void loadProfile();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddSavedJourney(event) {
    event.preventDefault();
    if (!savedJourney.from.trim() || !savedJourney.to.trim()) return;
    setError('');
    setNotice('');
    try {
      await addSavedJourney(
        {
          label: savedJourney.label.trim() || `${savedJourney.from} → ${savedJourney.to}`,
          from: savedJourney.from.trim(),
          to: savedJourney.to.trim(),
          preferredBusType: savedJourney.preferredBusType,
        },
        token,
      );
      setSavedJourney({ label: '', from: '', to: '', preferredBusType: '' });
      setNotice('Journey bookmark saved.');
      void loadProfile();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveSavedJourney(id) {
    setError('');
    try {
      await removeSavedJourney(id, token);
      setNotice('Saved journey removed.');
      void loadProfile();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />PASSENGER ACCOUNT</div>
          <h1>Profile, saved travellers &amp; preferences</h1>
          <p>Manage your passenger account, co-travellers, favorite routes, and journey alerts.</p>
        </div>
        {token && (
          <button type="button" className="button button-secondary" onClick={handleSignOut}>
            <LogOut size={14} /> Sign out
          </button>
        )}
      </div>

      {error && <div className="inline-alert error"><span>{error}</span><button type="button" onClick={() => setError('')}>×</button></div>}
      {notice && <div className="inline-alert success"><CheckCircle2 size={15} /><span>{notice}</span></div>}

      {!token ? (
        <div className="auth-layout">
          <section className="panel auth-card">
            <div className="auth-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={authTab === 'login'} className={`auth-tab ${authTab === 'login' ? 'active' : ''}`} onClick={() => setAuthTab('login')}>
                <LogIn size={14} /> Sign in
              </button>
              <button type="button" role="tab" aria-selected={authTab === 'register'} className={`auth-tab ${authTab === 'register' ? 'active' : ''}`} onClick={() => setAuthTab('register')}>
                <UserPlus size={14} /> Create account
              </button>
            </div>

            {authTab === 'login' ? (
              <form className="auth-form" onSubmit={handleLogin}>
                <label className="form-field">
                  Email address
                  <input type="email" required value={authForm.email} onChange={(e) => setAuthForm((f) => ({ ...f, email: e.target.value }))} placeholder="you@example.com" />
                </label>
                <label className="form-field">
                  Password
                  <input type="password" required value={authForm.password} onChange={(e) => setAuthForm((f) => ({ ...f, password: e.target.value }))} placeholder="••••••••" />
                </label>
                <button type="submit" className="button button-primary" disabled={saving}>
                  <LogIn size={14} /> {saving ? 'Signing in…' : 'Sign in'}
                </button>
              </form>
            ) : (
              <form className="auth-form" onSubmit={handleRegister}>
                <label className="form-field">
                  Full name
                  <input required minLength={2} value={authForm.name} onChange={(e) => setAuthForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Sai Kiran" />
                </label>
                <label className="form-field">
                  Email address
                  <input type="email" required value={authForm.email} onChange={(e) => setAuthForm((f) => ({ ...f, email: e.target.value }))} placeholder="you@example.com" />
                </label>
                <div className="auth-row">
                  <label className="form-field">
                    Phone (optional)
                    <input value={authForm.phone} onChange={(e) => setAuthForm((f) => ({ ...f, phone: e.target.value }))} placeholder="9876543210" />
                  </label>
                  <label className="form-field">
                    Home city (optional)
                    <input value={authForm.homeCity} onChange={(e) => setAuthForm((f) => ({ ...f, homeCity: e.target.value }))} placeholder="e.g. Paderu" />
                  </label>
                </div>
                <label className="form-field">
                  Password (min 8 characters)
                  <input type="password" required minLength={8} value={authForm.password} onChange={(e) => setAuthForm((f) => ({ ...f, password: e.target.value }))} placeholder="At least 8 characters" />
                </label>
                <button type="submit" className="button button-primary" disabled={saving}>
                  <UserPlus size={14} /> {saving ? 'Creating account…' : 'Create passenger account'}
                </button>
              </form>
            )}
          </section>

          {demoAuthEnabled ? (
            <section className="panel demo-auth-card">
              <div className="eyebrow"><span className="eyebrow-line" />QUICK DEMO ACCESS</div>
              <h2>Try with a demonstration profile</h2>
              <p>Demo mode creates a local short-lived JWT without needing registration. Not connected to official APSRTC accounts.</p>
              {demoProfiles.length > 0 && (
                <label className="form-field">
                  Choose sample passenger
                  <select value={selectedDemoId} onChange={(e) => setSelectedDemoId(e.target.value)}>
                    {demoProfiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.displayName} ({p.homeCity || 'AP'})</option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" className="button button-secondary" onClick={handleDemoSignIn} disabled={saving}>
                <Sparkles size={14} /> Demo passenger sign in
              </button>
            </section>
          ) : (
            <section className="panel demo-auth-card">
              <div className="eyebrow"><span className="eyebrow-line" />PERSISTENT ACCOUNT STORAGE</div>
              <h2>Saved permanently in MongoDB</h2>
              <p>Create an account or sign in to preserve your bookings, saved co-travellers, trusted contact, followed journey, complaints, and preferences across devices.</p>
              <button type="button" className="button button-secondary" onClick={() => setAuthTab('register')}>
                <UserPlus size={14} /> Create free passenger account
              </button>
            </section>
          )}
        </div>
      ) : (
        <>
          <section className="panel profile-summary-bar">
            <div className="profile-demo">
              <div className="profile-avatar">{(profile?.displayName ?? activeUser?.displayName ?? 'PA').slice(0, 2).toUpperCase()}</div>
              <div>
                <strong>{profile?.displayName ?? activeUser?.displayName ?? 'Passenger'}</strong>
                <span>
                  {profile?.demoCode ?? 'Passenger Account'} · {activeUser?.demo === false ? 'Registered account' : 'Local demo session'} · Home: {profile?.homeCity || 'Not set'} · {complaintsCount} complaint{complaintsCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>
            <div className="profile-quick-links">
              <Link className="button button-secondary" to="/passenger/reservations"><TicketCheck size={14} /> My bookings</Link>
              <Link className="button button-secondary" to="/passenger/complaints"><ClipboardList size={14} /> My complaints</Link>
            </div>
          </section>

          {loading && <div className="loading-row">Loading passenger profile…</div>}

          <div className="profile-grid">
            <section className="panel profile-card">
              <div className="passenger-subhead">
                <strong><UserRound size={15} /> Personal details &amp; preferences</strong>
                <span>Editable</span>
              </div>
              <form className="profile-form" onSubmit={handleSaveProfile}>
                <label className="form-field">
                  Display name
                  <input required value={editForm.displayName} onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))} />
                </label>
                <div className="auth-row">
                  <label className="form-field">
                    Email (account identifier)
                    <input type="email" readOnly disabled value={editForm.email} />
                  </label>
                  <label className="form-field">
                    Phone
                    <input value={editForm.phone} onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))} />
                  </label>
                </div>
                <label className="form-field">
                  Home city / mandal
                  <input value={editForm.homeCity} onChange={(e) => setEditForm((f) => ({ ...f, homeCity: e.target.value }))} placeholder="e.g. Paderu, Visakhapatnam" />
                </label>
                <label className="form-field">
                  Accessibility or boarding notes
                  <textarea rows={2} maxLength={300} value={editForm.accessibilityNotes} onChange={(e) => setEditForm((f) => ({ ...f, accessibilityNotes: e.target.value }))} placeholder="e.g. Prefer lower-deck or front-row seating" />
                </label>

                <div className="pref-block">
                  <strong><Bell size={14} /> Notification preferences</strong>
                  <label className="toggle-row">
                    <input type="checkbox" checked={editForm.notificationPreferences.delayAlerts} onChange={(e) => setEditForm((f) => ({ ...f, notificationPreferences: { ...f.notificationPreferences, delayAlerts: e.target.checked } }))} />
                    <span>Service delay advisories</span>
                  </label>
                  <label className="toggle-row">
                    <input type="checkbox" checked={editForm.notificationPreferences.boardingAlerts} onChange={(e) => setEditForm((f) => ({ ...f, notificationPreferences: { ...f.notificationPreferences, boardingAlerts: e.target.checked } }))} />
                    <span>Approaching stop &amp; boarding alerts</span>
                  </label>
                  <label className="toggle-row">
                    <input type="checkbox" checked={editForm.notificationPreferences.serviceAdvisories} onChange={(e) => setEditForm((f) => ({ ...f, notificationPreferences: { ...f.notificationPreferences, serviceAdvisories: e.target.checked } }))} />
                    <span>Route &amp; ghat-road weather advisories</span>
                  </label>
                </div>

                <div className="pref-block">
                  <strong><Route size={14} /> Favorite routes</strong>
                  <div className="chip-group">
                    {routes.slice(0, 14).map((route) => {
                      const active = editForm.favoriteRouteCodes.includes(route.code);
                      return (
                        <button
                          key={route.code}
                          type="button"
                          className={`select-chip-btn ${active ? 'active' : ''}`}
                          onClick={() => toggleFavoriteRoute(route.code)}
                        >
                          {route.code}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pref-block">
                  <strong><Bookmark size={14} /> Favorite boarding stops</strong>
                  <div className="chip-group">
                    {stops.slice(0, 12).map((stop) => {
                      const active = editForm.favoriteStops.includes(stop.code);
                      return (
                        <button
                          key={stop.code}
                          type="button"
                          className={`select-chip-btn ${active ? 'active' : ''}`}
                          onClick={() => toggleFavoriteStop(stop.code)}
                        >
                          {stop.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button type="submit" className="button button-primary" disabled={saving}>
                  <Save size={14} /> {saving ? 'Saving…' : 'Save profile & preferences'}
                </button>
              </form>
            </section>

            <div className="profile-side-stack">
              <section className="panel profile-card">
                <div className="passenger-subhead">
                  <strong><Users size={15} /> Saved co-travellers</strong>
                  <span>{profile?.savedPassengers?.length ?? 0} saved</span>
                </div>
                <form className="mini-crud-form" onSubmit={handleAddCoTraveller}>
                  <input required placeholder="Traveller name" value={coTraveller.name} onChange={(e) => setCoTraveller((c) => ({ ...c, name: e.target.value }))} />
                  <input type="number" min="1" max="120" placeholder="Age" value={coTraveller.age} onChange={(e) => setCoTraveller((c) => ({ ...c, age: e.target.value }))} />
                  <select aria-label="Gender" value={coTraveller.gender} onChange={(e) => setCoTraveller((c) => ({ ...c, gender: e.target.value }))}>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                  <select aria-label="Concession" value={coTraveller.concessionType} onChange={(e) => setCoTraveller((c) => ({ ...c, concessionType: e.target.value }))}>
                    <option value="none">General / None</option>
                    <option value="senior_citizen">Senior citizen</option>
                    <option value="student">Student</option>
                    <option value="divyangjan">Divyangjan</option>
                  </select>
                  <button type="submit" className="button button-primary"><Plus size={14} /> Add traveller</button>
                </form>

                <div className="saved-list">
                  {profile?.savedPassengers?.length ? (
                    profile.savedPassengers.map((person) => (
                      <div className="saved-item-card" key={person._id}>
                        <div>
                          <strong>{person.name}</strong>
                          <small>
                            {person.age ? `${person.age} yrs · ` : ''}
                            {person.gender?.replaceAll('_', ' ')} · {person.concessionType?.replaceAll('_', ' ')}
                          </small>
                        </div>
                        <button type="button" className="row-arrow" aria-label={`Remove ${person.name}`} onClick={() => handleRemoveCoTraveller(person._id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="muted-copy">No saved co-travellers yet. Add family or frequent companions for faster demo booking.</p>
                  )}
                </div>
              </section>

              <section className="panel profile-card">
                <div className="passenger-subhead">
                  <strong><Bookmark size={15} /> Saved journeys</strong>
                  <span>{profile?.savedJourneys?.length ?? 0} saved</span>
                </div>
                <form className="mini-crud-form" onSubmit={handleAddSavedJourney}>
                  <input placeholder="Label (e.g. Office commute)" value={savedJourney.label} onChange={(e) => setSavedJourney((j) => ({ ...j, label: e.target.value }))} />
                  <input required placeholder="From (e.g. Paderu)" value={savedJourney.from} onChange={(e) => setSavedJourney((j) => ({ ...j, from: e.target.value }))} />
                  <input required placeholder="To (e.g. Visakhapatnam)" value={savedJourney.to} onChange={(e) => setSavedJourney((j) => ({ ...j, to: e.target.value }))} />
                  <select aria-label="Preferred bus type" value={savedJourney.preferredBusType} onChange={(e) => setSavedJourney((j) => ({ ...j, preferredBusType: e.target.value }))}>
                    <option value="">Any service tier</option>
                    <option value="Pallevelugu">Pallevelugu</option>
                    <option value="Express">Express</option>
                    <option value="Ultra Deluxe">Ultra Deluxe</option>
                    <option value="Super Luxury">Super Luxury</option>
                  </select>
                  <button type="submit" className="button button-primary"><Plus size={14} /> Save journey</button>
                </form>

                <div className="saved-list">
                  {profile?.savedJourneys?.length ? (
                    profile.savedJourneys.map((item) => (
                      <div className="saved-item-card" key={item._id}>
                        <div>
                          <strong>{item.label || `${item.from} → ${item.to}`}</strong>
                          <small>{item.from} → {item.to}{item.preferredBusType ? ` · ${item.preferredBusType}` : ''}</small>
                        </div>
                        <div className="saved-item-actions">
                          <Link className="button button-secondary" to={`/passenger/routes?from=${encodeURIComponent(item.from)}&to=${encodeURIComponent(item.to)}`}>
                            Plan
                          </Link>
                          <button type="button" className="row-arrow" aria-label={`Remove ${item.label || item.from}`} onClick={() => handleRemoveSavedJourney(item._id)}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="muted-copy">Save frequent routes like Paderu → Visakhapatnam for one-click journey planning.</p>
                  )}
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

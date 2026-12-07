import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Bot, BusFront, Check, ChevronDown, LogOut, Menu, Search, UserRound, X } from 'lucide-react';
import { portals, portalRole } from '../data/portals.js';
import {
  clearAuthSession,
  fetchNotifications,
  fetchResource,
  fetchSosAlerts,
  logoutAccount,
  markNotificationRead,
  onAuthChange,
  readActiveToken,
  readActiveUser,
} from '../lib/api.js';
import { getDemoSocket } from '../lib/socket.js';

export default function PortalLayout({ portal, children }) {
  const [open, setOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [adminCounts, setAdminCounts] = useState({ complaints: 0, sos: 0 });
  const role = portalRole(portal);
  const [activeUser, setActiveUser] = useState(() => readActiveUser(role));

  const location = useLocation();
  const navigate = useNavigate();
  const activeItem = portal.items.find((item) => item.path === location.pathname) ?? portal.items[0];
  const PortalIcon = portal.icon;

  const refreshShellData = useCallback(async () => {
    setActiveUser(readActiveUser(role));
    const token = readActiveToken(role);
    if (token) {
      fetchNotifications(token)
        .then((res) => setNotifications(res?.data ?? []))
        .catch(() => {});
    } else {
      setNotifications([]);
    }

    if (portal.id === 'administration') {
      const adminToken = readActiveToken('admin');
      if (adminToken) {
        Promise.allSettled([
          fetchResource('complaints', {}, adminToken),
          fetchSosAlerts({}, adminToken),
        ]).then(([complaintsRes, sosRes]) => {
          const openComplaints = complaintsRes.status === 'fulfilled'
            ? (complaintsRes.value?.data ?? []).filter((c) => !['resolved', 'closed'].includes(c.status)).length
            : 0;
          const activeSos = sosRes.status === 'fulfilled'
            ? (sosRes.value?.data ?? []).filter((s) => s.status !== 'resolved').length
            : 0;
          setAdminCounts({ complaints: openComplaints, sos: activeSos });
        });
      } else {
        setAdminCounts({ complaints: 0, sos: 0 });
      }
    }
  }, [portal.id, role]);

  useEffect(() => {
    refreshShellData();
    const unsubAuth = onAuthChange(refreshShellData);
    const socket = getDemoSocket(role);
    const onRefresh = () => refreshShellData();
    socket.on('demo:data-updated', onRefresh);
    socket.on('sos:alert', onRefresh);
    socket.on('notification:new', onRefresh);
    return () => {
      unsubAuth();
      socket.off('demo:data-updated', onRefresh);
      socket.off('sos:alert', onRefresh);
      socket.off('notification:new', onRefresh);
    };
  }, [refreshShellData, role]);

  useEffect(() => {
    setSwitcherOpen(false);
    setDrawerOpen(false);
  }, [location.pathname]);

  const unreadCount = notifications.filter((item) => !item.read).length;

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    const q = trimmed ? `?q=${encodeURIComponent(trimmed)}` : '';
    const target = portal.id === 'passenger'
      ? `/passenger/stops${q}`
      : portal.id === 'administration'
        ? `/admin/buses${q}`
        : portal.id === 'intelligence'
          ? `/intelligence/historical-data${q}`
          : `/crew/operations${q}`;
    navigate(target);
  };

  const handleMarkRead = async (id) => {
    const token = readActiveToken(role);
    if (!token) return;
    await markNotificationRead(id, token).catch(() => {});
    setNotifications((prev) => prev.map((item) => (item._id === id || item.id === id ? { ...item, read: true } : item)));
  };

  const handleSignOut = async () => {
    await logoutAccount(role);
    clearAuthSession(role);
    setActiveUser(null);
  };

  const alertTarget = portal.id === 'passenger'
    ? '/passenger/complaints'
    : portal.id === 'crew'
      ? '/crew/safety'
      : portal.id === 'intelligence'
        ? '/intelligence/anomaly-detection'
        : '/admin/incidents';

  return (
    <div className="app-shell">
      {open && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><BusFront size={21} strokeWidth={2.2} /></div>
          <div>
            <div className="brand-name">smart<span>track</span></div>
            <div className="brand-caption">APSRTC · SMART PORTAL</div>
          </div>
          <button className="icon-button sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>

        <div className="portal-label">WORKSPACE</div>
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="portal-switcher"
            style={{ width: '100%', background: '#fff', textAlign: 'left' }}
            onClick={() => setSwitcherOpen((value) => !value)}
            aria-expanded={switcherOpen}
          >
            <span className={`portal-icon ${portal.accent}`}><PortalIcon size={17} /></span>
            <div className="portal-switch-text">
              <strong>{portal.label}</strong>
              <small>Switch portal</small>
            </div>
            <ChevronDown size={15} className="muted-icon" />
          </button>
          {switcherOpen && (
            <div
              role="menu"
              style={{
                position: 'absolute', left: 0, right: 0, top: '62px', zIndex: 40,
                background: '#fff', border: '1px solid #e2eaec', borderRadius: '10px',
                boxShadow: '0 10px 28px #142f401a', padding: '6px',
              }}
            >
              {portals.map((entry) => {
                const EntryIcon = entry.icon;
                return (
                  <Link
                    key={entry.id}
                    to={entry.base}
                    onClick={() => { setSwitcherOpen(false); setOpen(false); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '9px', padding: '8px 9px',
                      borderRadius: '7px', textDecoration: 'none', color: '#243c48', fontSize: '11px', fontWeight: 600,
                      background: entry.id === portal.id ? '#eef7f5' : 'transparent',
                    }}
                  >
                    <span className={`portal-icon ${entry.accent}`} style={{ width: 26, height: 26 }}><EntryIcon size={14} /></span>
                    <span>{entry.label}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="portal-label nav-label">NAVIGATION</div>
        <nav className="side-nav" aria-label={`${portal.label} navigation`}>
          {portal.items.map((item) => {
            const Icon = item.icon;
            const badge = portal.id === 'administration' && item.label === 'Complaints' && adminCounts.complaints > 0
              ? adminCounts.complaints
              : portal.id === 'administration' && item.label === 'Incidents & SOS' && adminCounts.sos > 0
                ? adminCounts.sos
                : 0;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === portal.home}
                onClick={() => setOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {badge > 0 && <span className="nav-count">{badge}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-dot"><span /></div>
            <div>
              <strong>Demonstration boundary</strong>
              <p>Live sim &amp; public Paderu info</p>
            </div>
          </div>
          <div className="user-row">
            <div className="avatar">{activeUser?.displayName ? activeUser.displayName.slice(0, 2).toUpperCase() : 'ST'}</div>
            <div className="user-meta">
              <strong>{activeUser?.displayName ?? 'Guest / Demo'}</strong>
              <span>{activeUser ? `${activeUser.role} signed in` : `${portal.label} workspace`}</span>
            </div>
            {activeUser ? (
              <button type="button" className="icon-button" title="Sign out" aria-label="Sign out" onClick={handleSignOut}>
                <LogOut size={15} />
              </button>
            ) : (
              <Link className="icon-button" to={portal.id === 'passenger' ? '/passenger/profile' : portal.base} title="Sign in" aria-label="Sign in">
                <UserRound size={15} />
              </Link>
            )}
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <button className="icon-button menu-toggle" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumbs">
            <span>APSRTC Smart Track</span>
            <span className="crumb-slash">/</span>
            <strong>{activeItem.label}</strong>
          </div>
          <div className="topbar-actions" style={{ position: 'relative' }}>
            <form className="search-box" onSubmit={handleSearchSubmit}>
              <Search size={15} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={portal.id === 'passenger' ? 'Search stops...' : portal.id === 'administration' ? 'Search buses...' : 'Quick search...'}
                aria-label="Quick search"
                style={{ border: 0, background: 'transparent', outline: 'none', width: '100%', fontSize: '10px', color: '#243c48' }}
              />
            </form>
            {portal.id === 'passenger' && (
              <Link className="icon-button" to="/passenger/assistant" title="AI Travel Assistant" aria-label="Open AI Travel Assistant">
                <Bot size={18} />
              </Link>
            )}
            <button
              type="button"
              className="icon-button notification-button"
              onClick={() => setDrawerOpen((value) => !value)}
              aria-label="Open notifications"
              aria-expanded={drawerOpen}
            >
              <Bell size={18} />
              {(unreadCount > 0 || adminCounts.sos > 0) && <i />}
            </button>
            <Link className="top-avatar" to={portal.id === 'passenger' ? '/passenger/profile' : portal.base} style={{ textDecoration: 'none' }}>
              {activeUser?.displayName ? activeUser.displayName.slice(0, 2).toUpperCase() : 'ST'}
            </Link>

            {drawerOpen && (
              <div
                style={{
                  position: 'absolute', right: 0, top: '44px', width: '310px', maxWidth: '90vw',
                  background: '#fff', border: '1px solid #e3ecee', borderRadius: '11px',
                  boxShadow: '0 14px 34px #142f4020', zIndex: 60, padding: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <strong style={{ fontSize: '11px', color: '#1b3542' }}>Notifications &amp; Alerts</strong>
                  <Link to={alertTarget} onClick={() => setDrawerOpen(false)} style={{ fontSize: '9px', color: '#0d9584', fontWeight: 700, textDecoration: 'none' }}>
                    Open alerts
                  </Link>
                </div>
                {notifications.length === 0 ? (
                  <p style={{ fontSize: '10px', color: '#7f8f96', margin: '8px 0' }}>
                    {activeUser ? 'No notifications right now.' : 'Sign in to view role-specific notifications and alerts.'}
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: '7px', maxHeight: '260px', overflowY: 'auto' }}>
                    {notifications.slice(0, 8).map((item) => {
                      const id = item._id ?? item.id;
                      return (
                        <div key={id} style={{ padding: '8px', borderRadius: '7px', background: item.read ? '#f8fafb' : '#eef8f5', border: '1px solid #e6efef' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                            <strong style={{ fontSize: '10px', color: '#213c47' }}>{item.title}</strong>
                            {!item.read && (
                              <button type="button" onClick={() => handleMarkRead(id)} style={{ border: 0, background: 'transparent', color: '#0d9584', fontSize: '9px', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                                <Check size={12} /> Read
                              </button>
                            )}
                          </div>
                          <p style={{ fontSize: '9px', color: '#6b7e86', margin: '4px 0 0' }}>{item.message}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <div className="portal-strip">
          {portals.map((entry) => (
            <Link key={entry.id} to={entry.base} className={`portal-tab ${entry.id === portal.id ? 'selected' : ''}`}>
              <span className={`tab-dot ${entry.accent}`} />{entry.label}
            </Link>
          ))}
        </div>
        <section className="page-content">{children}</section>
        <footer className="page-footer">
          <span>APSRTC Smart Track</span>
          <span>Demonstration platform · Simulated GPS &amp; public reference data · Not connected to official APSRTC OPRS</span>
        </footer>
      </main>
    </div>
  );
}

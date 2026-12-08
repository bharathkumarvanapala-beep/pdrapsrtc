import { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import {
  createResource,
  createStaffUser,
  deleteResource,
  fetchResource,
  fetchStaffUsers,
  updateResource,
  updateStaffUser,
} from '../../lib/api.js';
import {
  AdminAlerts,
  AdminAuthGate,
  AdminModal,
  AdminStatusPill,
  CREW_DUTY_STATUSES,
  CREW_ROLES,
  CREW_SHIFTS,
  DemoNoticeBanner,
  formatDateTime,
  titleCase,
  useAdminAuth,
} from './adminShared.jsx';

const emptyCrewForm = {
  employeeCode: '',
  displayName: '',
  role: 'driver',
  depotId: '',
  busId: '',
  dutyStatus: 'off_duty',
  shift: 'Morning',
  phone: '',
};

export default function AdminCrew() {
  const auth = useAdminAuth();
  const [crewList, setCrewList] = useState([]);
  const [staffUsers, setStaffUsers] = useState([]);
  const [buses, setBuses] = useState([]);
  const [depots, setDepots] = useState([]);
  const [staffForm, setStaffForm] = useState({ name: '', email: '', password: '', role: 'crew', profileId: '' });
  const [staffSaving, setStaffSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [dutyFilter, setDutyFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCrew, setEditingCrew] = useState(null);
  const [form, setForm] = useState(emptyCrewForm);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [busesRes, depotsRes] = await Promise.allSettled([
        fetchResource('buses', {}, auth.token),
        fetchResource('depots', {}, auth.token),
      ]);
      if (busesRes.status === 'fulfilled') setBuses(busesRes.value?.data ?? []);
      if (depotsRes.status === 'fulfilled') setDepots(depotsRes.value?.data ?? []);

      if (auth.token) {
        const [crewRes, usersRes] = await Promise.all([
          fetchResource('crew', {}, auth.token),
          fetchStaffUsers(auth.token).catch(() => ({ data: [] })),
        ]);
        setCrewList(crewRes?.data ?? []);
        setStaffUsers(usersRes?.data ?? []);
      } else {
        setCrewList([]);
        setStaffUsers([]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [auth.token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const busById = useMemo(() => new Map(buses.map((b) => [b._id, b])), [buses]);
  const depotById = useMemo(() => new Map(depots.map((d) => [d._id, d])), [depots]);

  const filteredCrew = useMemo(() => {
    const q = query.trim().toLowerCase();
    return crewList.filter((member) => {
      if (roleFilter !== 'all' && member.role !== roleFilter) return false;
      if (dutyFilter !== 'all' && member.dutyStatus !== dutyFilter) return false;
      if (!q) return true;
      return [member.employeeCode, member.displayName, member.role, member.shift, member.phone]
        .some((val) => String(val ?? '').toLowerCase().includes(q));
    });
  }, [crewList, query, roleFilter, dutyFilter]);

  function openCreate() {
    setEditingCrew(null);
    setForm(emptyCrewForm);
    setModalOpen(true);
  }

  function openEdit(member) {
    setEditingCrew(member);
    setForm({
      employeeCode: member.employeeCode ?? '',
      displayName: member.displayName ?? '',
      role: member.role ?? 'driver',
      depotId: member.depotId ?? '',
      busId: member.busId ?? '',
      dutyStatus: member.dutyStatus ?? 'off_duty',
      shift: member.shift ?? 'Morning',
      phone: member.phone ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!auth.token) {
      setError('Sign in as Admin before saving crew records.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        employeeCode: form.employeeCode.trim(),
        displayName: form.displayName.trim(),
        role: form.role,
        depotId: form.depotId || null,
        busId: form.busId || null,
        dutyStatus: form.dutyStatus,
        shift: form.shift,
        phone: form.phone.trim(),
      };
      if (editingCrew) {
        await updateResource('crew', editingCrew._id, payload, auth.token);
        setNotice(`Updated crew member ${payload.displayName} (${payload.employeeCode}).`);
      } else {
        await createResource('crew', payload, auth.token);
        setNotice(`Added crew member ${payload.displayName} (${payload.employeeCode}).`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickDuty(member, dutyStatus) {
    if (!auth.token) return;
    setError('');
    setNotice('');
    try {
      await updateResource('crew', member._id, { dutyStatus }, auth.token);
      setNotice(`Updated ${member.displayName}'s duty status to ${titleCase(dutyStatus)}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(member) {
    if (!auth.token) {
      setError('Sign in as Admin to remove crew records.');
      return;
    }
    if (!window.confirm(`Remove crew member ${member.displayName} (${member.employeeCode})?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteResource('crew', member._id, auth.token);
      setNotice(`Removed crew member ${member.displayName}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="passenger-module">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ADMINISTRATION PORTAL
          </div>
          <h1>Crew &amp; Duty Allocation</h1>
          <p>Manage driver/conductor roster, depot assignments, bus allocations, shifts, and duty status.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button" style={{ background: '#fff', border: '1px solid #dfe7ea', color: '#274350' }} onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add crew member
          </button>
        </div>
      </div>

      <DemoNoticeBanner auth={auth} />
      <AdminAuthGate auth={auth} onSignedIn={(msg) => setNotice(msg)} />
      <AdminAlerts error={error} notice={notice} onClearError={() => setError('')} onClearNotice={() => setNotice('')} />

      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
          <label className="form-field">
            Search crew
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Employee code, name, phone..." />
          </label>
          <label className="form-field">
            Role
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">All roles</option>
              {CREW_ROLES.map((role) => (
                <option key={role} value={role}>{titleCase(role)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Duty status
            <select value={dutyFilter} onChange={(e) => setDutyFilter(e.target.value)}>
              <option value="all">All duty statuses</option>
              {CREW_DUTY_STATUSES.map((status) => (
                <option key={status} value={status}>{titleCase(status)}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ marginBottom: 10 }}>
          <div>
            <h2>Crew Roster ({filteredCrew.length})</h2>
            <p>Assign buses and update duty shifts for operational readiness.</p>
          </div>
        </div>
        <div className="module-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee Code</th>
                <th>Name</th>
                <th>Role &amp; Shift</th>
                <th>Depot</th>
                <th>Assigned Bus</th>
                <th>Duty Status</th>
                <th>Last Check-In</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCrew.map((member) => {
                const bus = busById.get(member.busId);
                const depot = depotById.get(member.depotId);
                return (
                  <tr key={member._id}>
                    <td><strong>{member.employeeCode}</strong></td>
                    <td>
                      <div className="service-name">
                        <span className="service-icon"><Users size={14} /></span>
                        <div>
                          <strong>{member.displayName}</strong>
                          {member.phone && <div style={{ fontSize: 8, color: '#849399' }}>{member.phone}</div>}
                        </div>
                      </div>
                    </td>
                    <td>{titleCase(member.role)} · {member.shift || 'Morning'}</td>
                    <td>{depot ? `${depot.name} (${depot.code})` : member.depotId || 'Unassigned'}</td>
                    <td>{bus ? `${bus.busNumber} (${bus.routeId || 'No route'})` : member.busId || 'Unassigned'}</td>
                    <td><AdminStatusPill status={member.dutyStatus} /></td>
                    <td>{formatDateTime(member.lastCheckInAt)}</td>
                    <td className="module-actions">
                      <select
                        aria-label={`Duty status for ${member.displayName}`}
                        value={member.dutyStatus}
                        onChange={(e) => void handleQuickDuty(member, e.target.value)}
                      >
                        {CREW_DUTY_STATUSES.map((status) => (
                          <option key={status} value={status}>{titleCase(status)}</option>
                        ))}
                      </select>
                      <button type="button" className="row-arrow" aria-label={`Edit ${member.displayName}`} onClick={() => openEdit(member)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="row-arrow" aria-label={`Delete ${member.displayName}`} onClick={() => void handleDelete(member)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!filteredCrew.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 20 }}>
                    {auth.token ? 'No crew records match your filters.' : 'Sign in as Admin above to load crew roster.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {auth.token && (
        <section className="panel" style={{ marginTop: 14 }}>
          <div className="panel-heading">
            <div>
              <h2>Portal Login Accounts (MongoDB)</h2>
              <p>Create persistent login credentials for Crew, Intelligence, or Admin portals stored permanently in MongoDB.</p>
            </div>
            <span className="select-chip">{staffUsers.length} account{staffUsers.length === 1 ? '' : 's'}</span>
          </div>

          <form
            className="module-form"
            style={{ marginBottom: 14 }}
            onSubmit={async (event) => {
              event.preventDefault();
              setError('');
              setNotice('');
              setStaffSaving(true);
              try {
                const payload = {
                  name: staffForm.name,
                  email: staffForm.email,
                  password: staffForm.password,
                  role: staffForm.role,
                  ...(staffForm.role === 'crew' && staffForm.profileId ? { profileId: staffForm.profileId } : {}),
                };
                const res = await createStaffUser(payload, auth.token);
                setStaffForm({ name: '', email: '', password: '', role: 'crew', profileId: '' });
                setNotice(`Created persistent ${res?.data?.role ?? payload.role} account for ${res?.data?.email ?? payload.email}.`);
                await loadAll();
              } catch (err) {
                setError(err.message);
              } finally {
                setStaffSaving(false);
              }
            }}
          >
            <label className="form-field">
              Full name *
              <input required minLength={2} value={staffForm.name} onChange={(e) => setStaffForm((s) => ({ ...s, name: e.target.value }))} placeholder="e.g. Paderu Lead Driver" />
            </label>
            <label className="form-field">
              Email *
              <input type="email" required value={staffForm.email} onChange={(e) => setStaffForm((s) => ({ ...s, email: e.target.value }))} placeholder="crew@apsrtc-smart-track.app" />
            </label>
            <label className="form-field">
              Password (min 8 chars) *
              <input type="password" required minLength={8} value={staffForm.password} onChange={(e) => setStaffForm((s) => ({ ...s, password: e.target.value }))} placeholder="At least 8 characters" />
            </label>
            <label className="form-field">
              Portal role
              <select value={staffForm.role} onChange={(e) => setStaffForm((s) => ({ ...s, role: e.target.value }))}>
                <option value="crew">Crew</option>
                <option value="intelligence">Intelligence</option>
                <option value="admin">Admin</option>
                <option value="passenger">Passenger</option>
              </select>
            </label>
            {staffForm.role === 'crew' && (
              <label className="form-field">
                Link Crew Roster Profile
                <select value={staffForm.profileId} onChange={(e) => setStaffForm((s) => ({ ...s, profileId: e.target.value }))}>
                  <option value="">Default / General</option>
                  {crewList.map((member) => (
                    <option key={member._id} value={member._id}>
                      {member.employeeCode} · {member.displayName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="form-submit" style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button type="submit" className="button button-primary" disabled={staffSaving}>
                <Plus size={14} /> {staffSaving ? 'Creating…' : 'Create portal account'}
              </button>
            </div>
          </form>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Linked Profile</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {staffUsers.map((account) => (
                  <tr key={account.id}>
                    <td><strong>{account.displayName}</strong></td>
                    <td>{account.email}</td>
                    <td>{titleCase(account.role)}</td>
                    <td>{account.profileId || '—'}</td>
                    <td><AdminStatusPill status={account.active ? 'active' : 'offline'} /></td>
                    <td>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={async () => {
                          setError('');
                          try {
                            await updateStaffUser(account.id, { active: !account.active }, auth.token);
                            setNotice(`${account.active ? 'Disabled' : 'Enabled'} login for ${account.email}.`);
                            await loadAll();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {account.active ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
                {!staffUsers.length && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 16 }}>
                      No staff/passenger UserAccount documents found in MongoDB yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <AdminModal
        open={modalOpen}
        title={editingCrew ? `Edit Crew · ${editingCrew.displayName}` : 'Add Crew Member'}
        subtitle="Allocate depot, assigned bus, shift, and duty status."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="module-form" style={{ margin: 0 }}>
          <label className="form-field">
            Employee code *
            <input required value={form.employeeCode} onChange={(e) => setForm((c) => ({ ...c, employeeCode: e.target.value }))} placeholder="e.g. DEMO-108" />
          </label>
          <label className="form-field">
            Full name *
            <input required value={form.displayName} onChange={(e) => setForm((c) => ({ ...c, displayName: e.target.value }))} placeholder="e.g. Demo Driver Paderu" />
          </label>
          <label className="form-field">
            Role
            <select value={form.role} onChange={(e) => setForm((c) => ({ ...c, role: e.target.value }))}>
              {CREW_ROLES.map((role) => (
                <option key={role} value={role}>{titleCase(role)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Shift
            <select value={form.shift} onChange={(e) => setForm((c) => ({ ...c, shift: e.target.value }))}>
              {CREW_SHIFTS.map((shift) => (
                <option key={shift} value={shift}>{shift}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Depot
            <select value={form.depotId} onChange={(e) => setForm((c) => ({ ...c, depotId: e.target.value }))}>
              <option value="">Unassigned</option>
              {depots.map((d) => (
                <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Assigned bus
            <select value={form.busId} onChange={(e) => setForm((c) => ({ ...c, busId: e.target.value }))}>
              <option value="">Unassigned</option>
              {buses.map((b) => (
                <option key={b._id} value={b._id}>{b.busNumber} ({b.routeId || 'No route'})</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Duty status
            <select value={form.dutyStatus} onChange={(e) => setForm((c) => ({ ...c, dutyStatus: e.target.value }))}>
              {CREW_DUTY_STATUSES.map((status) => (
                <option key={status} value={status}>{titleCase(status)}</option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Contact phone
            <input value={form.phone} onChange={(e) => setForm((c) => ({ ...c, phone: e.target.value }))} placeholder="Demo contact number" />
          </label>

          <div className="form-submit" style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : editingCrew ? 'Save changes (PATCH)' : 'Add crew member'}
            </button>
            <button type="button" className="button" style={{ background: '#fff', border: '1px solid #d7e2e5', color: '#39525e' }} onClick={() => setModalOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

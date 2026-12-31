import React, { useEffect, useState } from 'react';

const EMPTY_FORM = { partnerCompanyId: '', title: '', description: '', type: 'partnership', evidenceUrl: '' };

function CollaborationTrackRecord({ companyId, collaborations = [], canEdit, token, apiUrl, onChange, onSessionExpired }) {
  const [companies, setCompanies] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [ratings, setRatings] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canEdit || !token) return;
    let active = true;
    setError('');
    fetch(`${apiUrl}/api/companies`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load companies');
        if (active) setCompanies(data.filter((company) => company.id !== companyId));
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [apiUrl, canEdit, companyId, token]);

  async function send(method, suffix, body) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch(`${apiUrl}/api/companies/${companyId}/collaborations${suffix}`, {
        method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body)
      });
      const data = await response.json();
      if (response.status === 401) {
        onSessionExpired?.(data.error || 'Your session expired. Please sign in again.');
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Unable to update collaboration');
      setMessage(method === 'POST' ? 'Collaboration sent to your partner for confirmation.' : 'Response saved.');
      if (method === 'POST') setForm(EMPTY_FORM);
      await onChange();
    } catch (requestError) {
      setError(requestError.message || 'Unable to update collaboration');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel collaboration-track">
      <div className="section-header">
        <h2>B2B collaboration track record</h2>
        <span>Only partner-confirmed work contributes to reputation</span>
      </div>
      <p>Public records are confirmed by the other company. Pending requests are visible only to the two companies.</p>
      {error && <p className="error-note" role="alert">{error}</p>}
      {message && <p className="success-note" role="status">{message}</p>}
      {collaborations.length === 0 && <p>No confirmed collaborations yet.</p>}
      {collaborations.map((entry) => (
        <article key={entry.id} className="profile-card">
          <h3>{entry.title}</h3>
          <p>{entry.requesterCompanyName} &amp; {entry.partnerCompanyName} · {entry.type} · {entry.status}</p>
          <p>{entry.description}</p>
          {entry.evidenceUrl && <a href={entry.evidenceUrl} target="_blank" rel="noreferrer">View evidence</a>}
          {entry.status === 'confirmed' && entry.rating && <p>Partner rating for {entry.requesterCompanyName}: {entry.rating}/5</p>}
          {entry.status === 'pending' && entry.partnerCompanyId === companyId && canEdit && (
            <div className="collaboration-response">
              <label>
                Rate {entry.requesterCompanyName} (optional)
                <select value={ratings[entry.id] || ''} onChange={(event) => setRatings({ ...ratings, [entry.id]: event.target.value })}>
                  <option value="">No rating</option>
                  {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}/5</option>)}
                </select>
              </label>
              <button type="button" disabled={busy} onClick={() => send('PATCH', `/${entry.id}`, { status: 'confirmed', rating: ratings[entry.id] ? Number(ratings[entry.id]) : null })}>Confirm collaboration</button>
              <button type="button" className="secondary-action" disabled={busy} onClick={() => send('PATCH', `/${entry.id}`, { status: 'declined' })}>Decline</button>
            </div>
          )}
        </article>
      ))}
      {canEdit && (
        <form className="profile-edit-form" onSubmit={(event) => { event.preventDefault(); send('POST', '', form); }}>
          <h3>Record a collaboration</h3>
          <label>Partner company
            <select required value={form.partnerCompanyId} onChange={(event) => setForm({ ...form, partnerCompanyId: event.target.value })}>
              <option value="">Choose a company</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
          </label>
          <label>Type
            <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
              <option value="partnership">Partnership</option><option value="project">Project</option><option value="referral">Referral</option><option value="advisory">Advisory</option><option value="other">Other</option>
            </select>
          </label>
          <label>Title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
          <label className="profile-edit-wide">Outcome or what you delivered
            <textarea required maxLength={1000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          <label className="profile-edit-wide">Public evidence URL (optional; do not include private information)
            <input type="url" maxLength={2000} placeholder="https://…" value={form.evidenceUrl} onChange={(event) => setForm({ ...form, evidenceUrl: event.target.value })} />
          </label>
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Send for partner confirmation'}</button>
        </form>
      )}
    </section>
  );
}

export default CollaborationTrackRecord;

import React, { useEffect, useRef, useState } from 'react';
import { useAccount } from './account.js';
import { useSession } from './use-session.js';
import { readSession, writeSession } from './session.js';
import { parseScramble, parseTurnSequence } from './model/fto.js';
import { formatAlgorithm } from './view-notation.js';
import { PLANNER_VERSION } from './model/planner-analysis.js';

const draftKey = 'fto-planner-report-draft';
export default function PlannerFeedback({ active, plan, onClose }) {
  const dialog = useRef(), { account, profile, error: accountError } = useAccount(),
    [draft] = useState(() => readSession(draftKey)), [scramble, setScramble] = useState(draft?.scramble ?? formatAlgorithm(active.scramble)),
    [kind, setKind] = useState(draft?.kind ?? 'too_alien'), [description, setDescription] = useState(draft?.description ?? ''),
    [suggestion, setSuggestion] = useState(draft?.suggestion ?? ''), [busy, setBusy] = useState(false), [error, setError] = useState(''),
    [sent, setSent] = useState(false), request = useRef(crypto.randomUUID());
  useSession(draftKey, sent ? {} : { scramble, kind, description, suggestion });
  useEffect(() => { dialog.current.showModal(); }, []);
  async function submit(event) {
    event.preventDefault(); if (!profile) { account?.openAccount(); return; }
    setBusy(true); setError('');
    try {
      parseScramble(scramble); if (suggestion.trim()) parseTurnSequence(suggestion);
      if (description.trim().length < 5) throw new Error('Add a description.');
      const context = { version: PLANNER_VERSION, searched: active, suggestion,
        plan: plan ? { moves: plan.moves, startMoves: plan.startMoves, color: plan.color, mode: plan.finalMode,
          target: plan.target.first, category: plan.analysis.category, score: plan.score, summary: plan.analysis.summary,
          steps: plan.steps, influence: plan.influence, construction: plan.construction } : null };
      await account.rpc('submit_fb_planner_feedback', { report_scramble: scramble, report_level: active.level,
        report_kind: kind, report_description: description, report_context: context, report_request_id: request.current });
      setSent(true); writeSession(draftKey, {});
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="planner-dialog" onClose={onClose} aria-labelledby="planner-report-title">
    <div className="settings-heading"><h2 id="planner-report-title">Planner feedback</h2><button type="button" className="settings-close" aria-label="Close feedback" onClick={() => dialog.current.close()}>×</button></div>
    {sent ? <p role="status">Report sent.</p> : <form onSubmit={submit} className="planner-report-form">
      <label>Scramble<input value={scramble} maxLength={4096} onChange={(e) => setScramble(e.target.value)} /></label>
      <label>Issue<select value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="too_alien">Too hard to find</option><option value="missed_obvious">Missed an obvious solution</option><option value="other">Other</option>
      </select></label>
      <label>Description<textarea aria-label="Description" required minLength={5} maxLength={5000} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <label>Your solution (optional)<input value={suggestion} maxLength={4096} onChange={(e) => setSuggestion(e.target.value)} /></label>
      {(error || accountError) && <p className="error" role="alert">{error || accountError}</p>}
      <button type="submit" className="solve" disabled={busy || !account}>{busy ? 'Sending…' : profile ? 'Send report' : 'Sign in to send'}</button>
    </form>}
  </dialog>;
}

export function PlannerReports({ onClose, onUseScramble }) {
  const dialog = useRef(), { account, profile } = useAccount(), [status, setStatus] = useState('open'), [page, setPage] = useState(0),
    [data, setData] = useState({ reports: [], total: 0 }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    if (!account || !profile?.admin) return;
    let cancelled = false; setBusy(true); setError('');
    account.rpc('fb_planner_feedback_page', { page_offset: page * 30, page_limit: 30, review_status: status })
      .then((value) => { if (!cancelled) setData(value); }).catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [account, profile, status, page, revision]);
  async function review(id, next) {
    try { await account.rpc('review_fb_planner_feedback', { report_id: id, next_status: next }); setRevision((n) => n + 1); }
    catch (e) { setError(e.message); }
  }
  return <dialog ref={dialog} className="planner-dialog planner-reports" onClose={onClose} aria-labelledby="planner-reports-title">
    <div className="settings-heading"><h2 id="planner-reports-title">Planner reports</h2><button type="button" className="settings-close" aria-label="Close reports" onClick={() => dialog.current.close()}>×</button></div>
    {!profile?.admin ? <p>Administrator access required.</p> : <>
      <label>Status<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
        {['open', 'reviewed', 'dismissed', 'all'].map((s) => <option key={s}>{s}</option>)}
      </select></label>
      {busy && <p role="status">Loading…</p>}{error && <p role="alert" className="error">{error}</p>}
      {data.reports.map((report) => <article className="planner-report" key={report.id}>
        <div className="planner-plan-meta"><strong>{report.username}</strong><span>Level {report.level}</span><span>{report.kind.replaceAll('_', ' ')}</span><time>{new Date(report.created_at).toLocaleString()}</time></div>
        <code>{report.scramble}</code><p className="planner-report-description">{report.description}</p>
        {report.context?.suggestion && <p>Suggested: <code>{report.context.suggestion}</code></p>}
        {report.context?.plan && <details><summary>Reported plan</summary><pre>{JSON.stringify(report.context, null, 2)}</pre></details>}
        <div className="planner-tools"><button onClick={() => { onUseScramble(report); dialog.current.close(); }}>Load scramble</button>
          <button onClick={() => review(report.id, 'reviewed')}>Reviewed</button><button onClick={() => review(report.id, 'dismissed')}>Dismiss</button></div>
      </article>)}
      <nav className="planner-tools"><button disabled={!page || busy} onClick={() => setPage(page - 1)}>Previous</button><span>{data.total} reports</span><button disabled={(page + 1) * 30 >= data.total || busy} onClick={() => setPage(page + 1)}>Next</button></nav>
    </>}
  </dialog>;
}

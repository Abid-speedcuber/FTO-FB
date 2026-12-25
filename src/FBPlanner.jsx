import React, { useEffect, useMemo, useRef, useState } from 'react';
import Viewer from './Viewer.jsx';
import AccountButton from './AccountButton.jsx';
import PlannerFeedback, { PlannerReports } from './PlannerFeedback.jsx';
import { useAccount } from './account.js';
import { useSession } from './use-session.js';
import { readSession } from './session.js';
import { FACES, names, parseScramble } from './model/fto.js';
import { formatAlgorithm } from './view-notation.js';
import { DEFAULT_CIF_FRAME } from './vendor/orientation.js';
import { PLANNER_VERSION } from './model/planner-analysis.js';
import ScrambleInput from './ScrambleInput.jsx';
import HoldInput from './HoldInput.jsx';
import PlannerContinuations from './PlannerContinuations.jsx';
import { PLANNER_LEVELS, nearestPlannerLevel } from './planner-preferences.js';

const levelName = (n) => n === 15 ? 'Optimal FB engine' : n === 14 ? 'Advanced influence' : n === 13 ? 'Engine-assisted starts' : n === 12 ? 'Challenge' : n === 11 ? 'Top human' : n >= 10 ? 'Full FB planning' : n >= 7 ? 'FC+1 planning' : 'Start planning';
const checkpointNames = { fc: 'FC', 'pseudo-fc+1': 'PFC+1', 'fc+1': 'FC+1', fb: 'FB' };
function openingLabel(plan) {
  if (!plan.autoContinuation) return plan.analysis.category.name;
  const category = plan.analysis.category;
  const opening = plan.startMode === 'fc' ? 'FC' : category.key === 'ab' ? 'AB' : 'PAB';
  const placement = opening === 'PAB' ? category.name.split(' · ').slice(1).join(', ') : '';
  return `${opening} → ${checkpointNames[plan.finalMode]}${placement ? ` · ${placement}` : ''}`;
}
export default function FBPlanner({ stickerBrightness }) {
  const [saved] = useState(() => readSession('fto-fb-planner')),
    [text, setText] = useState(saved?.text ?? ''), [level, setLevel] = useState(() => nearestPlannerLevel(saved?.level ?? 1)), [colors, setColors] = useState(saved?.colors ?? [0]),
    [active, setActive] = useState(saved?.active ?? { scramble: [], colors: [0], level: 1, setup: false }), [plans, setPlans] = useState(saved?.version === PLANNER_VERSION ? saved.plans ?? [] : []),
    [selected, setSelected] = useState(saved?.version === PLANNER_VERSION ? saved.selectedId ?? null : null),
    [branch, setBranch] = useState(saved?.version === PLANNER_VERSION ? saved.branch ?? null : null),
    [frame, setFrame] = useState(DEFAULT_CIF_FRAME), [status, setStatus] = useState(saved?.status === 'searching' ? 'stopped' : saved?.version === PLANNER_VERSION ? saved.status ?? 'idle' : 'idle'),
    [progress, setProgress] = useState(''), [error, setError] = useState(saved?.version === PLANNER_VERSION ? saved.error ?? '' : ''), [result, setResult] = useState(saved?.version === PLANNER_VERSION ? saved.result ?? null : null),
    [feedback, setFeedback] = useState(false), [reports, setReports] = useState(false), [copied, setCopied] = useState(false),
    [viewRequest, setViewRequest] = useState(null), holdInput = useRef(), worker = useRef(), job = useRef(0),
    { profile } = useAccount();
  useSession('fto-fb-planner', { version: PLANNER_VERSION, text, level, colors, active, plans, selectedId: selected, branch, status, error, result });
  useEffect(() => () => worker.current?.terminate(), []);
  const selectedPlan = plans.find((plan) => plan.id === selected) ?? null, viewing = selectedPlan && (branch ?? selectedPlan),
    solutionKey = JSON.stringify([viewing?.moves, viewing?.color, viewing?.target]), solution = useMemo(() => viewing ? {
    moves: viewing.moves, color: viewing.color, target: viewing.target,
  } : undefined, [solutionKey]), busy = status === 'searching';
  function receivePlans(next) {
    setPlans(next);
    setSelected((old) => next.some((plan) => plan.id === old) ? old : null);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(plans.map((plan) => formatAlgorithm(plan.moves, frame)).join('\n'));
      setCopied(true); setTimeout(() => setCopied(false), 1600);
    } catch { setError('Could not copy plans.'); }
  }
  function start(event) {
    event.preventDefault(); let scramble;
    try { scramble = parseScramble(text); if (!colors.length) throw new Error('Select a color.'); }
    catch (e) { setError(e.message); return; }
    worker.current?.terminate(); const revision = ++job.current;
    worker.current = new Worker(new URL('./planner.worker.js', import.meta.url), { type: 'module' });
    setActive({ scramble, colors, level, setup: true }); setPlans([]); setSelected(null); setBranch(null); setError(''); setResult(null); setStatus('searching'); setProgress('Finding starts…');
    worker.current.onmessage = ({ data }) => {
      if (revision !== job.current) return;
      if (data.type === 'progress') setProgress(data.message ?? `Depth ${data.depth} · ${Number(data.nodes ?? 0).toLocaleString()} nodes`);
      if (data.type === 'plans') receivePlans(data.plans);
      if (data.type === 'done') { receivePlans(data.plans); setStatus('done'); setResult({ elapsed: data.elapsed, examined: data.examined,
        truncated: data.truncated, optimalDepth: data.optimalDepth }); }
      if (data.type === 'error') { setError(data.message); setStatus('error'); }
    };
    worker.current.onerror = (event) => { if (revision === job.current) { setError(event.message || 'Planner failed.'); setStatus('error'); } };
    worker.current.postMessage({ scramble, colors, level });
  }
  return <main className="fb-planner">
    <div className="planner-heading"><h2>FB planner</h2><div className="planner-tools">
      <button type="button" onClick={() => setFeedback(true)}>Feedback</button>
      {profile?.admin && <button type="button" onClick={() => setReports(true)}>Reports</button>}<AccountButton />
    </div></div>
    <form className="solver-input planner-input" onSubmit={start}>
      <label htmlFor="planner-scramble">Scramble</label>
      <ScrambleInput id="planner-scramble" aria-label="Planner scramble" value={text} onValueChange={setText} disabled={busy} />
      <div className="planner-controls"><fieldset className="planner-colors" disabled={busy} aria-label="Planner colors"><legend>{colors.length <= 2 ? colors.map((c) => names[c]).join(', ') || 'Colors' : `${colors.length} colors`}</legend>
        <div className="colors">{FACES.map((face, i) => <label key={i} className={`swatch ${colors.includes(i) ? 'chosen' : ''}`} style={{ '--color': face.color }}>
          <input type="checkbox" aria-label={names[i]} checked={colors.includes(i)} onChange={() => setColors((old) => old.includes(i) ? old.filter((c) => c !== i) : [...old, i].sort())} /><span aria-hidden="true">{colors.includes(i) ? '✓' : ''}</span>
        </label>)}</div>
      </fieldset><label className="planner-level">Level {level} · {levelName(level)}
        <input type="range" aria-label="Planner level" aria-valuetext={`Level ${level} · ${levelName(level)}`} disabled={busy}
          min="1" max="15" step="1" list="planner-levels" value={level} onChange={(e) => setLevel(nearestPlannerLevel(e.target.value))}
          onKeyDown={(event) => {
            const index = PLANNER_LEVELS.indexOf(level), next = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key) ? index + 1 :
              ['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key) ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? PLANNER_LEVELS.length - 1 : null;
            if (next == null) return;
            event.preventDefault(); setLevel(PLANNER_LEVELS[Math.max(0, Math.min(PLANNER_LEVELS.length - 1, next))]);
          }} />
        <datalist id="planner-levels">{PLANNER_LEVELS.map((n) => <option key={n} value={n} label={`${n}`} />)}</datalist>
      </label>
        {busy ? <button className="solve stop" type="button" onClick={() => { ++job.current; worker.current?.terminate(); setStatus('stopped'); }}>Stop</button> : <button className="solve" type="submit">Plan</button>}
      </div>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    <section className="planner-layout"><div className="planner-results">
      <div className="results-bar"><div className="results-summary">
        <span role="status">{busy ? progress : plans.length ? `${plans.length} ${plans.length === 1 ? 'plan' : 'plans'} · level ${active.level}${result?.optimalDepth != null ? ` · ${result.optimalDepth} moves, optimal` : ''}${status === 'stopped' ? ' · stopped' : ''}` : status === 'done' ? 'No plan found within this search budget.' : status === 'stopped' ? 'Stopped.' : ''}</span>
        <HoldInput ref={holdInput} frame={frame} onCommit={(hold) => setViewRequest({ frame: hold })} />
      </div>{plans.length > 0 && <button type="button" className="quiet" onClick={copy}>{copied ? 'Copied' : 'Copy all'}</button>}</div>
      {(active.setup || plans.length > 0) && <div className="active-scramble"><span>Scramble</span><code>{formatAlgorithm(active.scramble) || 'Solved state'}</code></div>}
      {plans.map((plan) => <article key={plan.id} className={`planner-plan ${selected === plan.id ? 'selected' : ''}`}>
        <button className="planner-plan-select" type="button" onClick={() => { setBranch(null); setSelected(plan.id); }} aria-pressed={selected === plan.id}>
          <span className="planner-plan-meta"><strong>{openingLabel(plan)}</strong><span>{names[plan.color]}</span><span>{plan.startMoves.length} start{plan.continuation?.length ? ` + ${plan.continuation.length} next` : ''}</span></span>
          <code>{formatAlgorithm(plan.startMoves, frame) || 'Already formed'}{plan.continuation?.length ? `${plan.autoContinuation ? ' → ' : ' / '}${formatAlgorithm(plan.continuation, frame)}` : ''}</code>
        </button>
        <p>{plan.analysis.summary}</p>
        {plan.construction?.simplifications?.map((change, i) => <p key={i}><code>{formatAlgorithm(change.before, frame)} = {formatAlgorithm(change.after, frame) || 'cancel'}</code></p>)}
        {(plan.continuationStatus === 'budget-limited' || plan.continuationStatus === 'not-searched' && plan.horizon !== 'start') && <span className="planner-unverified">Continuation unverified</span>}
        {plan.continuationStatus === 'level-limited' && <span className="planner-unverified">Continuation exceeds this level</span>}
        <ol className="planner-steps">{plan.steps.map((step, i) => <li key={i}><code>{formatAlgorithm(plan.moves.slice(step.from, step.to), frame)}</code><span>{step.description}</span></li>)}</ol>
        <details><summary>Score {plan.score.total}</summary><dl className="planner-costs"><dt>Moves × type</dt><dd>{plan.score.start.toFixed(2)}</dd><dt>Findability</dt><dd>{plan.score.difficulty.toFixed(2)}</dd>{plan.evaluateContinuation !== false && <><dt>{plan.continuationEstimate != null ? 'Continuation lower bound' : 'Continuation'}</dt><dd>{plan.score.continuation.toFixed(2)}</dd></>}</dl></details>
        <button type="button" className="quiet" onClick={() => { setBranch(null); setSelected(plan.id); setFeedback(true); }}>Report this plan</button>
        {selected === plan.id && (plan.autoContinuation ? plan.finalMode : plan.startMode) !== 'fb' && <PlannerContinuations
          key={`${plan.id}:${plan.startMoves.join('.')}`}
          node={plan.autoContinuation ? { color: plan.color, moves: plan.moves, finalMode: plan.finalMode, target: plan.target } :
            { color: plan.color, moves: plan.startMoves, finalMode: plan.startMode, target: plan.startTarget ?? plan.target }}
          scramble={active.scramble} frame={frame} onSelect={setBranch}
          previewSecond={!plan.autoContinuation && active.level === 1 && plan.startMoves.length <= 2 && plan.analysis.category.key === 'ab'} />}
      </article>)}
    </div><Viewer sessionKey="fto-planner-viewer" scramble={active.scramble} colors={active.colors} mode={viewing?.finalMode ?? 'fb'} setup={active.setup ?? Boolean(active.scramble.length || plans.length)}
      solution={solution} selectionKey={selected} startAt={viewing === branch && branch ? branch.moves.length - branch.segment.length : 0} stickerBrightness={stickerBrightness} onFrameChange={setFrame}
      viewRequest={viewRequest} onViewInteraction={(hold) => holdInput.current?.follow(hold)} />
    </section>
    {feedback && <PlannerFeedback active={active} plan={selectedPlan} onClose={() => setFeedback(false)} />}
    {reports && <PlannerReports onClose={() => setReports(false)} onUseScramble={(report) => { setText(report.scramble); setLevel(nearestPlannerLevel(report.level)); }} />}
  </main>;
}

import React, { useEffect, useRef, useState } from 'react';
import { formatAlgorithm } from './view-notation.js';

const checkpointKey = (node) => `${node.finalMode}:${node.moves.join('.')}`;

export default function PlannerContinuations({ node, scramble, frame, level, onSelect, previewSecond = false }) {
  const [open, setOpen] = useState(false);
  const [trail, setTrail] = useState([]);
  const [results, setResults] = useState({});
  const [selected, setSelected] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const workers = useRef(new Map());
  const checkpoint = trail.at(-1) ?? node;
  const key = checkpointKey(checkpoint);
  const result = results[key];
  const branches = result?.branches ?? checkpoint.children;

  function load(checkpoint, extended = false) {
    const key = checkpointKey(checkpoint);
    if (workers.current.has(key)) return;
    setResults((old) => ({ ...old, [key]: { busy: true } }));
    const task = new Worker(new URL('./planner.worker.js', import.meta.url), { type: 'module' });
    workers.current.set(key, task);
    function finish(branches, error) {
      if (workers.current.get(key) !== task) return;
      task.terminate();
      workers.current.delete(key);
      setResults((old) => ({ ...old, [key]: { branches, error } }));
    }
    task.onmessage = ({ data }) => {
      if (data.type === 'continuations') finish(data.branches);
      if (data.type === 'error') finish([], data.message);
    };
    task.onerror = () => finish([], 'Continuation search failed.');
    task.postMessage({ type: 'continuation', scramble, node: checkpoint, level, extended,
      previewSecond: checkpoint === node && previewSecond });
  }

  useEffect(() => () => {
    for (const task of workers.current.values()) task.terminate();
    workers.current.clear();
  }, []);

  function navigate(nextTrail) {
    const destination = nextTrail.at(-1) ?? node;
    setTrail(nextTrail);
    setSelected(null);
    setShowAll(false);
    onSelect(destination === node ? null : destination);
    const destinationResult = results[checkpointKey(destination)];
    if (!destination.children && !destinationResult) load(destination);
  }

  return <section className="planner-continuations" aria-label="Continuations">
    <button className="quiet planner-continuation-toggle" type="button" aria-expanded={open} onClick={() => {
      setOpen(!open);
      if (!open && !branches && !result?.busy) load(checkpoint);
    }}>Continuation →</button>
    {open && <div className="planner-branches">
      {trail.length > 0 && <nav className="planner-branch-trail" aria-label="Continuation path">
        <button className="quiet" type="button" onClick={() => navigate([])}>Start</button>
        {trail.map((entry, index) => <React.Fragment key={checkpointKey(entry)}>
          <span aria-hidden="true">›</span>
          {index === trail.length - 1 ? <span aria-current="step">{entry.label}</span> :
            <button className="quiet" type="button" onClick={() => navigate(trail.slice(0, index + 1))}>{entry.label}</button>}
        </React.Fragment>)}
      </nav>}
      {result?.busy && <p role="status">Finding continuations…</p>}
      {branches?.length === 0 && <div className="planner-branch-status">
        <p role="status">{result?.error || 'No continuation found within this search budget.'}</p>
        <button type="button" onClick={() => load(checkpoint, true)}>Search deeper</button>
      </div>}
      {branches?.length > 0 && <ul className="planner-branch-list">
        {(showAll ? branches : branches.slice(0, 5)).map((branch) => {
          const id = checkpointKey(branch);
          return <li key={id}>
            <button type="button" className="planner-branch-select" aria-pressed={id === selected} onClick={() => {
              setSelected(id);
              onSelect(branch);
            }}>
              <span>{branch.label}<code>{formatAlgorithm(branch.segment, frame)}</code></span>
              <small>{branch.segment.length} {branch.segment.length === 1 ? 'move' : 'moves'}</small>
            </button>
            {id === selected && <div className="planner-branch-detail">
              {branch.breakdown && <ol className="planner-branch-steps">
                {branch.breakdown.map((step, index) => <li key={index}><span>{step.label}</span><code>{formatAlgorithm(step.moves, frame)}</code></li>)}
              </ol>}
              {branch.preview && branch.children?.[0] && <p>
                {branch.children[0].label} <code>{formatAlgorithm(branch.children[0].segment, frame)}</code>
              </p>}
              {branch.finalMode === 'fb' ? <span className="planner-branch-finished">First block complete</span> :
                <button className="quiet planner-continuation-toggle" type="button" onClick={() => navigate([...trail, branch])}>Continuation →</button>}
            </div>}
          </li>;
        })}
      </ul>}
      {branches?.length > 5 && !showAll && <button className="quiet planner-branch-more" type="button"
        onClick={() => setShowAll(true)}>Show {branches.length - 5} more</button>}
    </div>}
  </section>;
}

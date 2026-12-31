import React, { useEffect, useMemo, useRef, useState } from "react";
import { readSession, writeSession, VIEWER_SESSION_KEY } from "./session.js";
import { DEFAULT_CIF_FRAME, frameForCamera, snappedViewRotation } from "./vendor/orientation.js";
import { formatHold, moveNamesForFrame, turnName } from "./view-notation.js";
import { PuzzleViewer } from "./vendor/puzzle-viewer.js";
import WheelMoves from "./WheelMoves.jsx";
import { solutionTimeline } from "./model/planner-hold.js";
import { seekTiming, completedTurn, highlightedTurn } from "./playback-timeline.js";
import {
  solvedState,
  applyMove,
  puzzleTurns,
  candidateMask,
  solutionMask,
  stickerPositions,
} from "./model/fto.js";
export default function Viewer({
  sessionKey = VIEWER_SESSION_KEY,
  stickerBrightness,
  scramble,
  colors,
  mode,
  setup,
  solution,
  selectionKey,
  startAt = 0,
  movePresentation,
  holdPlan,
  active = true,
  onFrameChange,
  onViewInteraction,
  viewRequest,
}) {
  const [frame, setFrame] = useState(DEFAULT_CIF_FRAME);
  const frameCallback = useRef(), interactionCallback = useRef(), applyingHold = useRef(false);
  frameCallback.current = onFrameChange;
  interactionCallback.current = onViewInteraction;
  const moveNames = moveNamesForFrame(frame);
  const timeline = useMemo(() => solutionTimeline(solution?.moves ?? [], holdPlan), [solution, holdPlan]);
  const timelineMoves = useMemo(() => timeline.map(({ move }) => puzzleTurns[move]), [timeline]);
  const topology = timeline.flatMap((action, index) => action.to ? [index] : []).join(',');
  const previousTimeline = useRef(null);
  const plannedHold = useRef(holdPlan);
  plannedHold.current = holdPlan;
  const [saved] = useState(() => readSession(sessionKey));
  const host = useRef(),
    viewer = useRef(),
    frames = useRef([]),
    raf = useRef(),
    index = useRef(0),
    turnPause = useRef();
  const [step, setStep] = useState(0),
    [currentMove, setCurrentMove] = useState(null),
    [isPlaying, setPlaying] = useState(false),
    [speed, setSpeed] = useState([250, 500, 900].includes(saved?.speed) ? saved.speed : 500),
    [error, setError] = useState(""),
    [backStickers, setBackStickers] = useState(saved?.backStickers !== false);
  const mask = useRef(),
    playRevision = useRef(0),
    aligning = useRef(false),
    homeView = useRef(),
    firstFrame = useRef(true),
    context = useRef(null),
    turnProgress = useRef(0),
    saveTimer = useRef(),
    saveLatest = useRef();
  saveLatest.current = () => {
    if (!context.current || !viewer.current) return;
    writeSession(sessionKey, {
      signature: context.current, topology, step: index.current, progress: turnProgress.current,
      camera: viewer.current.view(), speed, backStickers,
    });
  };
  const scheduleSave = () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveLatest.current(), 150);
  };
  const halt = () => {
    playRevision.current++;
    if (aligning.current) {
      viewer.current?.cancelViewAnimation();
      aligning.current = false;
      applyingHold.current = false;
    }
    cancelAnimationFrame(raf.current);
    clearTimeout(turnPause.current);
    viewer.current?.cancelPlaybackAnimation();
    setPlaying(false);
    setCurrentMove(completedTurn(index.current + turnProgress.current));
    scheduleSave();
  };
  function travel(destination, { quick = false, autoplay = false } = {}) {
    halt();
    const revision = playRevision.current;
    setPlaying(autoplay);
    const update = (cursor, highlight) => {
      index.current = Math.floor(cursor);
      turnProgress.current = cursor - index.current;
      setStep(index.current);
      setCurrentMove(highlight);
    };
    function align(frame, duration, done) {
      if (!frame || !viewer.current) { done(); return; }
      const view = viewer.current.view(), rotation = snappedViewRotation(frame).toArray();
      const cosine = Math.abs(view.rotation.reduce((sum, value, i) => sum + value * rotation[i], 0));
      if (cosine > 0.9999) { done(); return; }
      applyingHold.current = aligning.current = true;
      viewer.current.animateView({ ...view, rotation }, duration, () => {
        aligning.current = applyingHold.current = false;
        if (revision !== playRevision.current) return;
        setFrame(frame);
        frameCallback.current?.(frame);
        interactionCallback.current?.(frame);
        done();
      });
    }
    function next() {
      if (revision !== playRevision.current) return;
      const from = index.current + turnProgress.current;
      if (from === destination) { halt(); return; }
      const forward = from < destination;
      const actionIndex = forward ? Math.floor(from) : Math.ceil(from) - 1;
      const action = timeline[actionIndex];
      const rotationTime = quick && Math.abs(from - destination) > 1 ? 240 : 437.5;
      if (action.to) {
        setCurrentMove(actionIndex);
        align(forward ? action.from : action.to, rotationTime, () => {
          align(forward ? action.to : action.from, rotationTime, () => {
            const cursor = forward ? actionIndex + 1 : actionIndex;
            update(cursor, completedTurn(cursor));
            next();
          });
        });
        return;
      }
      let end = forward ? actionIndex + 1 : actionIndex;
      if (!autoplay) {
        while (end !== destination && !timeline[forward ? end : end - 1].to)
          end += forward ? 1 : -1;
      }
      align(action.frame, rotationTime, () => {
        if (!viewer.current) { update(end, completedTurn(end)); next(); return; }
        viewer.current.animatePlayback(frames.current, mask.current, timelineMoves, from, end,
          seekTiming(from, end, speed, quick), (cursor) => {
            update(cursor, highlightedTurn(cursor, from, end));
            scheduleSave();
          }, () => {
            if (autoplay && end < destination) turnPause.current = setTimeout(next, 100);
            else next();
          });
      });
    }
    if (index.current === destination && turnProgress.current === 0) {
      const previous = timeline[destination - 1];
      align(previous?.to ?? previous?.frame ?? timeline[destination]?.frame, 437.5, next);
    } else next();
  }
  const show = (destination, quick) => travel(destination, { quick });
  useEffect(() => {
    try {
      viewer.current = new PuzzleViewer(host.current, { showBackStickers: backStickers });
      viewer.current.resize();
      homeView.current = viewer.current.view();
      if (Array.isArray(saved?.camera?.rotation) && saved.camera.rotation.length === 4 &&
          saved.camera.rotation.every(Number.isFinite) && saved.camera.rotation.some((v) => v !== 0) &&
          saved.camera.radius >= 6 && saved.camera.radius <= 20) viewer.current.setView(saved.camera);
      const updateFrame = () => {
        const next = frameForCamera(viewer.current.camera);
        setFrame(next);
        frameCallback.current?.(next);
        if (!applyingHold.current) interactionCallback.current?.(next);
        scheduleSave();
      };
      viewer.current.controls.addEventListener("change", updateFrame);
      const interruptHold = () => {
        if (aligning.current || plannedHold.current) halt();
        applyingHold.current = false;
      };
      viewer.current.renderer.domElement.addEventListener("pointerdown", interruptHold);
      viewer.current.renderer.domElement.addEventListener("wheel", interruptHold, { passive: true });
      updateFrame();
    } catch (e) {
      setError(`3D viewer unavailable: ${e.message}`);
    }
    const flush = () => saveLatest.current();
    const hide = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      flush();
      clearTimeout(saveTimer.current);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
      cancelAnimationFrame(raf.current);
      clearTimeout(turnPause.current);
      viewer.current?.dispose();
    };
  }, []);
  useEffect(() => {
    halt();
    let state = solvedState(3);
    for (const m of scramble) state = applyMove(state, puzzleTurns[m]);
    frames.current = [state];
    for (const action of timeline) {
      if (action.move != null) state = applyMove(state, puzzleTurns[action.move]);
      frames.current.push(state);
    }
    const visibleColors = solution ? [solution.color] : setup ? colors : [];
    const relevant = new Set(visibleColors.flatMap((color) => [...candidateMask(color, mode)]));
    mask.current = solution ? solutionMask(stickerPositions([...scramble, ...solution.moves]), solution.target) : relevant;
    if (viewer.current) viewer.current.appearance = { trivial: relevant,
      trivialBrightness: stickerBrightness.trivial / 100, nonTrivialBrightness: stickerBrightness.nonTrivial / 100 };
    const signature = JSON.stringify([scramble, colors, mode, setup, solution?.moves, solution?.color]);
    const restoring = firstFrame.current && saved?.signature === signature;
    const previous = previousTimeline.current;
    const reformatting = previous?.signature === signature && previous.selectionKey === selectionKey &&
      previous.startAt === startAt && previous.timeline !== timeline;
    const atTurn = (turn) => turn === (solution?.moves.length ?? 0)
      ? timeline.length : timeline.findIndex((action) => action.at === turn);
    let restoredStep = Math.max(0, atTurn(startAt));
    if (restoring && Number.isInteger(saved.step)) {
      restoredStep = (saved.topology ?? '') === topology ? Math.min(saved.step, timeline.length)
        : saved.topology == null && saved.step < (solution?.moves.length ?? 0) ? atTurn(saved.step) : restoredStep;
    }
    if (reformatting) {
      const oldAction = previous.timeline[index.current];
      const match = oldAction && timeline.findIndex((action) => action.at === oldAction.at &&
        action.move === oldAction.move && action.to === oldAction.to);
      restoredStep = !oldAction ? timeline.length : match >= 0 ? match : atTurn(oldAction.at);
    }
    restoredStep = Math.max(0, restoredStep);
    index.current = restoredStep;
    const turn = timelineMoves[restoredStep];
    turnProgress.current = turn && restoring && Number.isFinite(saved.progress) ? Math.max(0, Math.min(saved.progress, 1))
      : turn && reformatting ? turnProgress.current : 0;
    context.current = signature;
    previousTimeline.current = { signature, selectionKey, startAt, timeline };
    setStep(restoredStep);
    setCurrentMove(completedTurn(restoredStep));
    viewer.current?.setPuzzle(3, frames.current[restoredStep], mask.current,
      turnProgress.current ? [{ move: turn, progress: turnProgress.current }] : []);
    if (solution && !firstFrame.current && active && !reformatting) raf.current = requestAnimationFrame(() => play());
    firstFrame.current = false;
    scheduleSave();
  }, [scramble, colors, mode, setup, solution, selectionKey, startAt, timeline]);
  useEffect(() => {
    if (!viewer.current?.appearance) return;
    viewer.current.setStickerAppearance({ ...viewer.current.appearance,
      trivialBrightness: stickerBrightness.trivial / 100, nonTrivialBrightness: stickerBrightness.nonTrivial / 100 });
  }, [stickerBrightness]);
  useEffect(() => {
    if (!active) halt();
  }, [active]);
  useEffect(scheduleSave, [speed, backStickers]);
  useEffect(() => {
    if (!viewRequest || !viewer.current) return;
    if (aligning.current || holdPlan) halt();
    applyingHold.current = true;
    try {
      viewer.current.animateView({
        ...viewer.current.view(), rotation: snappedViewRotation(viewRequest.frame).toArray(),
      }, 437.5, () => { applyingHold.current = false; });
    } catch { applyingHold.current = false; }
  }, [viewRequest]);
  function play() {
    if (!timeline.length) return;
    if (index.current >= timeline.length) {
      index.current = Math.max(0, timeline.findIndex((action) => action.at === startAt));
      turnProgress.current = 0;
      setStep(index.current);
      viewer.current?.setPuzzle(3, frames.current[index.current], mask.current);
    }
    travel(timeline.length, { autoplay: true });
  }
  return (
    <div className="viewer-panel">
      <div className="stage-head">
        <label className="back-stickers">
          <input
            type="checkbox"
            checked={backStickers}
            onChange={(e) => {
              setBackStickers(e.target.checked);
              viewer.current?.setBackStickers(e.target.checked);
            }}
          />
          Back stickers
        </label>
        <div className="view-actions">
          <button
            className="quiet"
            onClick={() => { if (holdPlan) halt(); viewer.current?.animateView(homeView.current, 437.5); }}
          >
            Reset View
          </button>
        </div>
      </div>
      <div className="stage" ref={host} />
      {error && <p role="alert">{error}</p>}
      <WheelMoves as="div" className="timeline" position={step} length={timeline.length} onSeek={(destination) => show(destination, true)}>
        {solution ? (
          solution.moves.length ? (
            timeline.map((action, i) => {
              const presentation = action.to ? "planner-hold-marker" : movePresentation?.(action.at);
              const name = action.to ? formatHold(action.to)
                : turnName(action.move, action.frame ? moveNamesForFrame(action.frame) : moveNames);
              return (
              <button
                key={i}
                onClick={() => show(i + 1, true)}
                aria-current={currentMove === i ? "step" : undefined}
                aria-label={action.to ? `Regrip ${name}` : presentation === 'planner-setup-move' ? `${name}, setup move` : undefined}
                className={[currentMove === i ? "current-move" : i < step ? "played" : "", presentation].filter(Boolean).join(" ")}
              >
                {name}
              </button>
              );
            })
          ) : (
            <span>Already complete</span>
          )
        ) : null}
      </WheelMoves>
      <div className="transport">
        <button

          aria-label="Back to scramble"
          onClick={() => show(0, true)}
          disabled={!solution}
        >
          ↶
        </button>
        <button

          aria-label="Previous move"
          disabled={!step && !turnProgress.current}
          onClick={() => show(turnProgress.current ? step : step - 1)}
        >
          ‹
        </button>
        <button
          className="play"
          onClick={() => (isPlaying ? halt() : play())}
          disabled={!solution?.moves.length}
        >
          {isPlaying ? "Ⅱ Pause" : "▶ Play"}
        </button>
        <button

          aria-label="Next move"
          disabled={!solution || step === timeline.length}
          onClick={() => show(step + 1)}
        >
          ›
        </button>
        <span className="step-count">
          {step} / {timeline.length}
        </span>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => {
            halt();
            setSpeed(+e.target.value);
          }}
        >
          <option value="900">0.5×</option>
          <option value="500">1×</option>
          <option value="250">2×</option>
        </select>
      </div>
    </div>
  );
}

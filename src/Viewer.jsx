import React, { useEffect, useRef, useState } from "react";
import { readSession, writeSession, VIEWER_SESSION_KEY } from "./session.js";
import { DEFAULT_CIF_FRAME, frameForCamera, snappedViewRotation } from "./vendor/orientation.js";
import { moveNamesForFrame } from "./view-notation.js";
import { PuzzleViewer } from "./vendor/puzzle-viewer.js";
import WheelMoves from "./WheelMoves.jsx";
import { seekTiming, completedTurn, highlightedTurn } from "./playback-timeline.js";
import {
  solvedState,
  applyMove,
  moves,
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
  const [saved] = useState(() => readSession(sessionKey));
  const host = useRef(),
    viewer = useRef(),
    frames = useRef([]),
    raf = useRef(),
    index = useRef(0),
    playing = useRef(false);
  const [step, setStep] = useState(0),
    [currentMove, setCurrentMove] = useState(null),
    [isPlaying, setPlaying] = useState(false),
    [speed, setSpeed] = useState([250, 500, 900].includes(saved?.speed) ? saved.speed : 500),
    [error, setError] = useState(""),
    [backStickers, setBackStickers] = useState(saved?.backStickers !== false);
  const mask = useRef(),
    homeView = useRef(),
    firstFrame = useRef(true),
    context = useRef(null),
    turnProgress = useRef(0),
    saveTimer = useRef(),
    saveLatest = useRef();
  saveLatest.current = () => {
    if (!context.current || !viewer.current) return;
    writeSession(sessionKey, {
      signature: context.current, step: index.current, progress: turnProgress.current,
      camera: viewer.current.view(), speed, backStickers,
    });
  };
  const scheduleSave = () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveLatest.current(), 150);
  };
  const halt = () => {
    cancelAnimationFrame(raf.current);
    viewer.current?.cancelPlaybackAnimation();
    playing.current = false;
    setPlaying(false);
    setCurrentMove(completedTurn(index.current + turnProgress.current));
    scheduleSave();
  };
  const show = (i, quick = false) => {
    halt();
    const from = index.current + turnProgress.current;
    if (from !== i) {
      viewer.current?.animatePlayback(frames.current, mask.current, solution.moves.map((m) => moves[m]), from, i,
        seekTiming(from, i, speed, quick), (cursor) => {
          index.current = Math.floor(cursor); turnProgress.current = cursor - index.current;
          setStep(index.current);
          setCurrentMove(highlightedTurn(cursor, from, i));
        }, scheduleSave);
      return;
    }
    index.current = i;
    turnProgress.current = 0;
    setStep(i);
    setCurrentMove(completedTurn(i));
    viewer.current?.setPuzzle(3, frames.current[i], mask.current);
  };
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
      const interruptHold = () => { applyingHold.current = false; };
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
      viewer.current?.dispose();
    };
  }, []);
  useEffect(() => {
    halt();
    let state = solvedState(3);
    for (const m of scramble) state = applyMove(state, moves[m]);
    frames.current = [state];
    for (const m of solution?.moves ?? []) {
      state = applyMove(state, moves[m]);
      frames.current.push(state);
    }
    const visibleColors = solution ? [solution.color] : setup ? colors : [];
    const relevant = new Set(visibleColors.flatMap((color) => [...candidateMask(color, mode)]));
    mask.current = solution ? solutionMask(stickerPositions([...scramble, ...solution.moves]), solution.target) : relevant;
    if (viewer.current) viewer.current.appearance = { trivial: relevant,
      trivialBrightness: stickerBrightness.trivial / 100, nonTrivialBrightness: stickerBrightness.nonTrivial / 100 };
    const signature = JSON.stringify([scramble, colors, mode, setup, solution?.moves, solution?.color]);
    const restoring = firstFrame.current && saved?.signature === signature;
    const restoredStep = restoring && Number.isInteger(saved.step)
      ? Math.max(0, Math.min(saved.step, frames.current.length - 1)) : Math.min(startAt, frames.current.length - 1);
    index.current = restoredStep;
    turnProgress.current = restoring && restoredStep < (solution?.moves.length ?? 0) &&
      Number.isFinite(saved.progress) ? Math.max(0, Math.min(saved.progress, 1)) : 0;
    context.current = signature;
    setStep(restoredStep);
    setCurrentMove(completedTurn(restoredStep));
    viewer.current?.setPuzzle(3, frames.current[restoredStep], mask.current,
      turnProgress.current ? [{ move: moves[solution.moves[restoredStep]], progress: turnProgress.current }] : []);
    if (solution && !firstFrame.current && active) raf.current = requestAnimationFrame(() => play());
    firstFrame.current = false;
    scheduleSave();
  }, [scramble, colors, mode, setup, solution, selectionKey, startAt]);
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
    applyingHold.current = true;
    try {
      viewer.current.animateView({
        ...viewer.current.view(), rotation: snappedViewRotation(viewRequest.frame).toArray(),
      }, 437.5, () => { applyingHold.current = false; });
    } catch { applyingHold.current = false; }
  }, [viewRequest]);
  function play() {
    if (!solution?.moves.length) return;
    halt();
    if (index.current >= solution.moves.length) {
      index.current = 0;
      turnProgress.current = 0;
      setStep(0);
    }
    playing.current = true;
    setPlaying(true);
    let started;
    function tick(time) {
      if (!playing.current) return;
      if (started === undefined) started = time - turnProgress.current * speed;
      const p = Math.max(0, Math.min(1, (time - started) / speed)),
        i = index.current;
      turnProgress.current = p;
      setCurrentMove(p > 0 ? i : completedTurn(i));
      scheduleSave();
      viewer.current?.setPuzzle(3, frames.current[i], mask.current, [
        { move: moves[solution.moves[i]], progress: p },
      ]);
      if (p === 1) {
        index.current++;
        turnProgress.current = 0;
        setStep(index.current);
        setCurrentMove(completedTurn(index.current));
        viewer.current?.setPuzzle(
          3,
          frames.current[index.current],
          mask.current,
        );
        started = time + 100;
        if (index.current === solution.moves.length) {
          halt();
          return;
        }
      }
      raf.current = requestAnimationFrame(tick);
    }
    raf.current = requestAnimationFrame(tick);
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
            onClick={() => { applyingHold.current = false; viewer.current?.animateView(homeView.current, 437.5); }}
          >
            Reset View
          </button>
        </div>
      </div>
      <div className="stage" ref={host} />
      {error && <p role="alert">{error}</p>}
      <WheelMoves as="div" className="timeline" position={step} length={solution?.moves.length ?? 0} onSeek={(destination) => show(destination, true)}>
        {solution ? (
          solution.moves.length ? (
            solution.moves.map((m, i) => {
              const presentation = movePresentation?.(i);
              return (
              <button
                key={i}
                onClick={() => show(i + 1, true)}
                aria-current={currentMove === i ? "step" : undefined}
                aria-label={presentation === 'planner-setup-move' ? `${moveNames[m]}, setup move` : undefined}
                className={[currentMove === i ? "current-move" : i < step ? "played" : "", presentation].filter(Boolean).join(" ")}
              >
                {moveNames[m]}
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
          disabled={!solution || step === solution.moves.length}
          onClick={() => show(step + 1)}
        >
          ›
        </button>
        <span className="step-count">
          {step} / {solution?.moves.length ?? 0}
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

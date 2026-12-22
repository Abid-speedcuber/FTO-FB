import React, { useEffect, useMemo, useRef, useState } from "react";
import { CASE_SESSION_KEY, readSession } from "./session.js";
import { useSession } from "./use-session.js";
import { DEFAULT_CIF_FRAME, frameForCamera, snappedViewRotation } from "./vendor/orientation.js";
import { casePresentation, caseSolutionNotation } from "./case-catalog.js";
import { PuzzleViewer } from "./vendor/puzzle-viewer.js";
import { moves, parseScramble } from "./model/fto.js";
import {
  CASE_MODES,
  casePlayback,
  partialTarget,
  partialKey,
} from "./model/cases.js";
import { CaseSnapshots, CASE_CAMERA_RADIUS } from "./case-snapshots.js";
import FinishHold from "./FinishHold.jsx";
import WheelMoves from "./WheelMoves.jsx";
import { seekTiming, completedTurn, highlightedTurn } from "./playback-timeline.js";

const PAGE_SIZE = 20;

function CasePlayer({ state, solution, hold, holdSignal, playSignal, action, onPlaying, onStep, onFrameChange, visible, focused, onRest }) {
  const host = useRef(),
    viewer = useRef(),
    raf = useRef(),
    index = useRef(0),
    progress = useRef(0),
    playing = useRef(false),
    orienting = useRef(false),
    inTurn = useRef(false),
    frameCallback = useRef();
  frameCallback.current = onFrameChange;
  const parts = useMemo(() => casePlayback(state, solution), [state, solution]);
  function pause() {
    cancelAnimationFrame(raf.current);
    viewer.current?.cancelPlaybackAnimation();
    viewer.current?.cancelViewAnimation();
    orienting.current = false;
    playing.current = false;
    onPlaying(false);
    onStep(index.current, progress.current > 0, completedTurn(index.current + progress.current));
  }
  function play() {
    if (!viewer.current) return;
    pause();
    if (index.current >= solution.length) {
      index.current = 0;
      progress.current = 0;
      onStep(0);
      viewer.current.setPuzzle(3, parts.frames[0], parts.mask);
    }
    playing.current = true;
    onPlaying(true);
    let start;
    function tick(time) {
      if (!playing.current) return;
      if (start === undefined) start = time - progress.current * 450;
      const p = Math.max(0, Math.min(1, (time - start) / 450)),
        i = index.current;
      progress.current = p;
      if (p > 0) {
        inTurn.current = true;
        onStep(index.current, true, i);
      }
      viewer.current.setPuzzle(3, parts.frames[i], parts.mask, [
        { move: moves[solution[i]], progress: p },
      ]);
      if (p === 1) {
        index.current++;
        progress.current = 0;
        inTurn.current = false;
        onStep(index.current);
        viewer.current.setPuzzle(3, parts.frames[index.current], parts.mask);
        if (index.current === solution.length) {
          pause();
          return;
        }
        start = time + 100;
      }
      raf.current = requestAnimationFrame(tick);
    }
    if (!solution.length) { pause(); return; }
    raf.current = requestAnimationFrame(tick);
  }
  useEffect(() => {
    index.current = 0;
    progress.current = 0;
    inTurn.current = false;
    onStep(0);
    try {
      viewer.current = new PuzzleViewer(host.current);
      viewer.current.resize();
      viewer.current.setFrame(3, parts.frames[0], parts.mask, [], {
        rotation: snappedViewRotation(DEFAULT_CIF_FRAME).toArray(), radius: CASE_CAMERA_RADIUS,
      });
      const interruptHold = () => { if (orienting.current) pause(); };
      viewer.current.renderer.domElement.addEventListener("pointerdown", interruptHold, true);
      viewer.current.renderer.domElement.addEventListener("wheel", interruptHold, { capture: true, passive: true });
      const updateFrame = () => frameCallback.current?.(frameForCamera(viewer.current.camera));
      viewer.current.controls.addEventListener("change", updateFrame);
      updateFrame();
    } catch (error) {
      host.current.textContent = "3D preview unavailable";
    }
    return () => {
      pause();
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);
  useEffect(() => {
    pause();
    index.current = 0; progress.current = 0; inTurn.current = false;
    onStep(0);
    viewer.current?.setPuzzle(3, parts.frames[0], parts.mask);
    orienting.current = true;
    viewer.current?.animateView({ ...viewer.current.view(), rotation: snappedViewRotation(holdSignal ? hold : DEFAULT_CIF_FRAME).toArray() },
      437.5, () => { orienting.current = false; });
  }, [parts, holdSignal]);
  useEffect(() => {
    if (focused || !viewer.current) return;
    pause();
    let cancelled = false, remaining = 2;
    const done = () => { if (!cancelled && --remaining === 0) onRest(); };
    const from = index.current + progress.current;
    if (from > 1) {
      index.current = 0; progress.current = 0; inTurn.current = false;
      viewer.current.setPuzzle(3, parts.frames[0], parts.mask);
      onStep(0); done();
    } else viewer.current.animatePlayback(parts.frames, parts.mask, solution.map((m) => moves[m]), from, 0,
      Math.max(200, from * 450), (cursor) => {
        index.current = Math.floor(cursor); progress.current = cursor - index.current;
        onStep(index.current, progress.current > 0);
      }, done);
    viewer.current.animateView({ rotation: snappedViewRotation(DEFAULT_CIF_FRAME).toArray(), radius: CASE_CAMERA_RADIUS }, 437.5, done);
    return () => { cancelled = true; pause(); };
  }, [focused]);
  useEffect(() => {
    if (!playSignal || !focused) return;
    if (action === "previous" || action === "next" || action?.type === "seek") {
      pause();
      const from = index.current + progress.current,
        to = Math.max(0, Math.min(solution.length,
          action?.type === "seek" ? action.step : index.current + (action === "next" ? 1 : progress.current > 0 ? 0 : -1)));
      const seek = () => viewer.current?.animatePlayback(parts.frames, parts.mask, solution.map((m) => moves[m]), from, to,
        seekTiming(from, to, 450, action?.type === "seek"), (cursor) => {
          index.current = Math.floor(cursor); progress.current = cursor - index.current;
          inTurn.current = progress.current > 0;
          onStep(index.current, inTurn.current, highlightedTurn(cursor, from, to));
        });
      if (action?.align) viewer.current?.animateView({ ...viewer.current.view(), rotation: snappedViewRotation(hold).toArray() }, 437.5, seek);
      else seek();
    } else {
      if (playing.current) pause();
      else play();
    }
  }, [playSignal]);
  useEffect(() => {
    if (!visible) { pause(); if (!focused) onRest(); }
  }, [visible]);
  return <div className="case-live" ref={host} />;
}
function CaseCard({
  entry,
  definition,
  mode,
  revision,
  index,
  mirrored,
  active,
  activate,
  pool,
  visible,
}) {
  const article = useRef(),
    [near, setNear] = useState(false),
    [live, setLive] = useState(false),
    [image, setImage] = useState(""),
    [error, setError] = useState(""),
    [playing, setPlaying] = useState(false),
    [step, setStep] = useState(0),
    [turning, setTurning] = useState(false),
    [currentMove, setCurrentMove] = useState(null),
    [selectedSolution, setSelectedSolution] = useState(0),
    [holdSignal, setHoldSignal] = useState(0),
    [frame, setFrame] = useState(DEFAULT_CIF_FRAME);
  const presentation = useMemo(() => casePresentation(entry, definition, mode, mirrored),
    [entry, definition, mode, mirrored]);
  const { state, solutions } = presentation, selected = solutions[selectedSolution], solution = selected.moves;
  const key = `${mode}:${entry.id}:${mirrored ? "mirror" : "base"}`;
  const previewView = useMemo(() => ({ rotation: snappedViewRotation(DEFAULT_CIF_FRAME).toArray() }), []);
  const snapshotKey = `${revision}:${mode}:${partialKey(partialTarget(state))}:home`;
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(article.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    pool
      .request(snapshotKey, state, previewView)
      .then((url) => {
        if (!cancelled) setImage(url);
      })
      .catch(() => {
        if (!cancelled) setError("Preview unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, [near, pool, snapshotKey, state, previewView]);
  const focused = active.key === key;
  useEffect(() => { if (focused) setLive(true); }, [focused]);
  useEffect(() => {
    if (!visible) {
      setLive(false); setStep(0); setTurning(false); setPlaying(false); setCurrentMove(null);
      setSelectedSolution(0); setHoldSignal(0); setFrame(DEFAULT_CIF_FRAME);
    }
  }, [visible]);
  const displayFrame = focused ? frame : DEFAULT_CIF_FRAME;
  const seekAlternative = (i, destination) => {
    const align = selectedSolution !== i || !focused;
    if (align) { setSelectedSolution(i); setHoldSignal((n) => n + 1); }
    activate(key, { type: "seek", step: destination, align });
  };
  return (
    <article
      ref={article}
      className={`case-card ${focused ? "focused" : ""}`}
      tabIndex={0}
      onFocus={() => activate(key, false)}
      aria-label={`Case ${index + 1}${mirrored ? ", mirror" : ""}`}
    >
      <div className="case-copy">
        <div className="case-meta">
          <span>#{index + 1}</span>
          {mirrored && <span>Mirror</span>}
        </div>
        {entry.name && <h2>{entry.name}</h2>}
        <div className="case-solutions">
          {solutions.map((alternative, i) => {
            const sameHold = alternative.hold.up === selected.hold.up && alternative.hold.front === selected.hold.front,
              notation = caseSolutionNotation(alternative, displayFrame, sameHold);
            const adjustments = alternative.faceAdjustments, depthThree = alternative.depthThreeAdjustments;
            return <div key={i} className="case-alternative" role="group" data-selected={solutions.length > 1 && selectedSolution === i}
              aria-label={`Solution ${i + 1}`}>
              <button type="button" className="case-select"
              aria-pressed={solutions.length > 1 ? selectedSolution === i : undefined}
              aria-label={`Solution ${i + 1}: ${alternative.kind === "flipped" && !definition.pseudo ? `${alternative.moves.length} moves, flipped: ` : ""}${notation.prefix} ${notation.algorithm}${notation.finish ? `; finish alignment ${notation.finish}` : ""}`}
              onClick={() => { setSelectedSolution(i); setHoldSignal((n) => n + 1); activate(key, false); }} />
              {notation.prefix && <span className="case-hold">{notation.prefix}</span>}
              <WheelMoves position={focused && selectedSolution === i ? step : 0} length={alternative.moves.length} onSeek={(destination) => seekAlternative(i, destination)}
                className={`case-algorithm${adjustments >= 2 ? " center-adjustment-two" : adjustments === 1 ? " center-adjustment-one" : depthThree ? " depth-three-adjustment" : ""}`}>
                {notation.algorithm ? notation.algorithm.split(" ").map((move, moveIndex) => <React.Fragment key={moveIndex}>
                  {moveIndex > 0 && " "}<button type="button" className={`case-move${focused && selectedSolution === i && currentMove === moveIndex ? " current-move" : ""}`}
                    aria-label={`Move ${moveIndex + 1}: ${move}`} aria-current={focused && selectedSolution === i && currentMove === moveIndex ? "step" : undefined}
                    onClick={() => seekAlternative(i, moveIndex + 1)}>{move}</button>
                </React.Fragment>) : "Already formed"}
              </WheelMoves>
              <FinishHold marker={notation.finish} />
              {alternative.kind === "flipped" && !definition.pseudo && <span className="case-kind">{alternative.moves.length}m · flipped</span>}
            </div>;
          })}
        </div>
        <div className="case-transport" role="group" aria-label="Solution playback">
          <button type="button" aria-label="Previous move" title="Previous move"
            disabled={!focused || (step === 0 && !turning)}
            onClick={() => activate(key, "previous")}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5v10m9-10-6 5 6 5Z" /></svg>
          </button>
          <button type="button" className="case-play"
            aria-label={focused && playing ? "Pause" : "Play"}
            title={focused && playing ? "Pause" : "Play"}
            onClick={() => activate(key, true)}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              {focused && playing
                ? <path d="M7 5v10m6-10v10" />
                : <path d="m7 4 9 6-9 6Z" />}
            </svg>
          </button>
          <button type="button" aria-label="Next move" title="Next move"
            disabled={focused && step === solution.length}
            onClick={() => activate(key, "next")}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 5v10M6 5l6 5-6 5Z" /></svg>
          </button>
        </div>
      </div>
      <div
        className="case-stage"
        onPointerDown={() => {
          article.current.focus();
          activate(key, false);
        }}
      >
        {visible && (focused || live) ? (
          <CasePlayer
            state={state}
            solution={solution}
            hold={selected.hold}
            holdSignal={holdSignal}
            playSignal={active.playSignal}
            action={active.action}
            onPlaying={setPlaying}
            onFrameChange={setFrame}
            onStep={(next, partial = false, move = completedTurn(next)) => { setStep(next); setTurning(partial); setCurrentMove(move); }}
            visible={visible}
            focused={focused}
            onRest={() => setLive(false)}
          />
        ) : image ? (
          <img src={image} alt="Orbitable FTO case preview" draggable="false" />
        ) : (
          <span className="case-loading">{error || "Loading preview…"}</span>
        )}
      </div>
    </article>
  );
}
export default function CaseList({ visible }) {
  const [saved] = useState(() => readSession(CASE_SESSION_KEY));
  const [mode, setMode] = useState(CASE_MODES.some((m) => m.id === saved?.mode) ? saved.mode : "arrow"),
    [depth, setDepth] = useState([1, 2, 3, 4].includes(saved?.depth) ? saved.depth : 1),
    [page, setPage] = useState(Number.isInteger(saved?.page) && saved.page > 0 ? saved.page : 1),
    [manifest, setManifest] = useState(null),
    [cases, setCases] = useState([]),
    [loadedCatalog, setLoadedCatalog] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [active, setActive] = useState({ key: "", playSignal: 0 });
  const pool = useMemo(() => new CaseSnapshots(), []),
    playCounter = useRef(0), scrollPosition = useRef(Math.max(0, saved?.scrollY ?? 0));
  const [scrollY, setScrollY] = useState(scrollPosition.current);
  useSession(CASE_SESSION_KEY, { mode, depth, page, scrollY }, (value) => ({ ...value, scrollY: scrollPosition.current }));
  useEffect(() => { if (!visible) setActive({ key: "", playSignal: 0 }); }, [visible]);
  useEffect(() => {
    if (!visible || loading || loadedCatalog !== `${mode}:${depth}`) return;
    let timer, restored = false;
    const restore = requestAnimationFrame(() => {
      window.scrollTo({ top: scrollPosition.current, behavior: "instant" }); restored = true;
    });
    const scroll = () => {
      if (!restored) return;
      scrollPosition.current = window.scrollY;
      clearTimeout(timer); timer = setTimeout(() => setScrollY(scrollPosition.current), 150);
    };
    window.addEventListener("scroll", scroll, { passive: true });
    return () => { cancelAnimationFrame(restore); clearTimeout(timer); window.removeEventListener("scroll", scroll); };
  }, [visible, loading, loadedCatalog, mode, depth, page]);
  useEffect(() => () => pool.dispose(), [pool]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}cases/manifest.json`, {
      cache: "no-cache",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error("Could not load the case catalog");
        return r.json();
      })
      .then((data) => {
        if (data.version !== 4) throw new Error("Case catalog is outdated. Reload to update.");
        setManifest(data);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setCases([]);
    setActive({ key: "", playSignal: 0 });
    fetch(`${import.meta.env.BASE_URL}cases/${mode}/${depth}.json`, {
      cache: "no-cache",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error("Could not load cases");
        return r.json();
      })
      .then((data) => {
        if (
          !Array.isArray(data) ||
          data.some(
            (c) =>
              typeof c.id !== "string" ||
              typeof c.name !== "string" ||
              !Array.isArray(c.state) || !Array.isArray(c.solutions) || !c.solutions.length ||
              c.solutions.some((solution) => typeof solution.algorithm !== "string" ||
                !Number.isInteger(solution.goal) || typeof solution.hold !== "string" ||
                !["primary", "flipped"].includes(solution.kind) ||
                (solution.kind === "primary" ? parseScramble(solution.algorithm).length !== depth
                  : parseScramble(solution.algorithm).length > depth)),
          )
        )
          throw new Error("Invalid case file");
        setCases(data);
        setLoadedCatalog(`${mode}:${depth}`);
        setPage((old) => Math.min(old, Math.max(1, Math.ceil(data.length / PAGE_SIZE))));
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [mode, depth]);
  const activate = (key, play) => {
    const signal = play ? ++playCounter.current : 0;
    setActive((old) =>
      old.key === key && !play ? old : { key, playSignal: signal, action: play === true ? "play" : play },
    );
  };
  const totalPages = Math.max(1, Math.ceil(cases.length / PAGE_SIZE)),
    definition = manifest?.modes[mode],
    slice = loadedCatalog === `${mode}:${depth}` ? cases.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : [];
  function changePage(next) {
    scrollPosition.current = 0; setScrollY(0);
    setPage(next);
    setActive({ key: "", playSignal: 0 });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const pagination = (
    <nav className="case-pagination" aria-label="Case pages">
      <button
        type="button"
        disabled={page === 1}
        onClick={() => changePage(page - 1)}
      >
        Previous
      </button>
      <label>
        Page{" "}
        <select
          aria-label="Case page"
          value={page}
          onChange={(e) => changePage(+e.target.value)}
        >
          {Array.from({ length: totalPages }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>{" "}
        / {totalPages}
      </label>
      <button
        type="button"
        disabled={page === totalPages}
        onClick={() => changePage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
  return (
    <main className="case-list" hidden={!visible}>
      <div className="case-toolbar">
        <label>
          Cases
          <select
            aria-label="Case type"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              scrollPosition.current = 0; setScrollY(0);
              setPage(1);
            }}
          >
            {CASE_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Distance
          <select
            aria-label="Case distance"
            value={depth}
            onChange={(e) => {
              setDepth(+e.target.value);
              scrollPosition.current = 0; setScrollY(0);
              setPage(1);
            }}
          >
            {[1, 2, 3, 4].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? "move" : "moves"}
              </option>
            ))}
          </select>
        </label>
        <span className="case-count">
          {!loading && cases.length
            ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, cases.length)} of ${cases.length}${definition?.mirrors ? " pairs" : ""}`
            : ""}
        </span>
        {pagination}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {loading && <p role="status">Loading cases…</p>}
      {definition && (
        <div className={definition.mirrors ? "case-pairs" : "case-center-grid"}>
          {slice.map((entry, i) => {
            const n = (page - 1) * PAGE_SIZE + i;
            const card = (mirrored) => (
              <CaseCard
                key={`${mode}:${depth}:${entry.id}:${mirrored}`}
                entry={entry}
                definition={definition}
                mode={mode}
                revision={manifest.revision}
                index={n}
                mirrored={mirrored}
                active={active}
                activate={activate}
                pool={pool}
                visible={visible}
              />
            );
            return definition.mirrors ? (
              <div className="case-pair" key={`${mode}:${depth}:${entry.id}`}>
                {card(false)}
                {card(true)}
              </div>
            ) : (
              card(false)
            );
          })}
        </div>
      )}
      {!loading && cases.length > 0 && pagination}
    </main>
  );
}

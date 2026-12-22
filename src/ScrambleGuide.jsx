import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { FACES, solved, physicalGroups } from './model/fto.js';
import ScrambleGuideExample from './ScrambleGuideExample.jsx';
import { DEFAULT_CIF_FRAME, snappedViewRotation } from './vendor/orientation.js';

const centers = new Set(physicalGroups().filter((piece) => piece.length === 1).flat());
const camera = new PerspectiveCamera(36, 1, 0.1, 100), rotation = snappedViewRotation(DEFAULT_CIF_FRAME).invert();
camera.position.set(0, 0, 10).applyQuaternion(rotation); camera.quaternion.copy(rotation); camera.updateMatrixWorld();
const visible = solved.filter((sticker) => FACES[Math.floor(sticker.id / 9)].normal.reduce((sum, v, i) => sum + v * camera.position.getComponent(i), 0) > 0.001),
  projected = visible.map((sticker) => ({ slot: sticker.id,
    points: sticker.vertices.map((point) => new Vector3(...point).multiplyScalar(2 / 3).project(camera)) })),
  extent = Math.max(...projected.flatMap(({ points }) => points.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)]))),
  triangles = projected.map(({ slot, points }) => ({ slot,
    points: points.map((p) => [160 + p.x / extent * 126, 160 - p.y / extent * 126]),
  }));

function SetupDiagram({ pattern, title }) {
  const paint = new Map(pattern), unwanted = new Set();
  for (const color of new Set(pattern.filter(([slot]) => centers.has(slot)).map(([, color]) => color))) {
    const intended = pattern.filter(([slot, c]) => centers.has(slot) && c === color);
    if (intended.length !== 1) continue;
    const face = Math.floor(intended[0][0] / 9);
    for (const slot of centers) if (Math.floor(slot / 9) === face && !paint.has(slot)) {
      paint.set(slot, color); unwanted.add(slot);
    }
  }
  return <svg viewBox="0 0 320 320" className="scramble-setup-diagram" role="img" aria-label={title}>
    {triangles.map(({ slot, points }) => {
      const color = paint.get(slot), center = points.reduce(([x, y], p) => [x + p[0] / 3, y + p[1] / 3], [0, 0]);
      return <g key={slot}>
        <polygon points={points.map((p) => p.join(',')).join(' ')} fill={color === undefined ? '#242830' : FACES[color].color} stroke="#000" strokeWidth="1.5" strokeLinejoin="round" />
        {unwanted.has(slot) && <g className="scramble-unwanted-mark" aria-hidden="true">
          <circle cx={center[0]} cy={center[1]} r="8" fill="#fff" stroke="#111" strokeWidth="1" />
          <path d={`M${center[0] - 3},${center[1] - 3}l6,6m0,-6l-6,6`} stroke="#111" strokeWidth="1.8" />
        </g>}
      </g>;
    })}
    <g className="scramble-face-labels" fill="currentColor" textAnchor="middle" fontSize="15" fontWeight="600">
      <text x="13" y="165">L</text><text x="307" y="165">R</text><text x="160" y="309">F</text>
    </g>
  </svg>;
}

const identityPalette = Array.from({ length: 8 }, (_, i) => i);
const titles = ['First center setup', 'Arrow block and FC+1 setup', 'After scrambling', 'Before you start', 'A dedicated training FTO'];

export default function ScrambleGuide({ training, onClose }) {
  const dialog = useRef(), body = useRef(), [catalog, setCatalog] = useState(null), [arrowExample, setArrowExample] = useState(null),
    [error, setError] = useState(''), [slide, setSlide] = useState(0),
    [example, setExample] = useState(training.mode.includes('fc+1') ? 'fc+1' : 'arrow');
  const palette = training.scramblePalette ?? identityPalette;
  useEffect(() => {
    dialog.current.showModal();
    const controller = new AbortController();
    const get = (path) => fetch(`${import.meta.env.BASE_URL}${path}`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Could not load the guide diagrams.'); return response.json(); });
    Promise.all([get('cases/manifest.json'), get('scramble-guide-arrow.json')])
      .then(([manifest, example]) => { setCatalog(manifest); setArrowExample(example); })
      .catch((e) => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => { body.current.scrollTop = 0; }, [slide]);
  const diagrams = useMemo(() => {
    if (!catalog) return null;
    const paint = (pattern) => pattern.map(([slot, color]) => [slot, palette[color]]), definition = catalog.modes[example];
    return { center: paint(catalog.modes.center.target), ordinary: paint(definition.displayTarget), pseudo: paint(definition.target) };
  }, [catalog, example, palette]);
  const next = () => slide === titles.length - 1 ? dialog.current.close() : setSlide(slide + 1);
  return <dialog ref={dialog} className="scramble-guide" aria-labelledby="scramble-guide-title" onClose={onClose}
    onKeyDown={(event) => {
      if (event.target.closest('select, input, textarea, [role="tablist"]') || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); setSlide((old) => Math.max(0, Math.min(titles.length - 1, old + (event.key === 'ArrowRight' ? 1 : -1))));
      }
    }}
    onClick={(event) => { if (event.target === event.currentTarget) {
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.current.close();
    } }}>
    <header className="scramble-guide-heading">
      <h2 id="scramble-guide-title">How to scramble</h2>
      <button type="button" autoFocus className="settings-close" aria-label="Close scramble guide" onClick={() => dialog.current.close()}>×</button>
    </header>
    <div className="scramble-guide-body" ref={body}>
      <section className="scramble-guide-slide" aria-labelledby="scramble-slide-title">
        <h3 id="scramble-slide-title">{titles[slide]}</h3>
        {slide === 0 && <>
          <p>Hold the solved first center on the <strong>Front</strong> face before scrambling.</p>
          {diagrams ? <figure className="scramble-center-setup"><SetupDiagram pattern={diagrams.center} title="First center starting hold" /></figure> : <p role="status">{error || 'Loading diagram…'}</p>}
        </>}
        {slide === 1 && <>
          <p>Hold your solved Arrow block or FC+1 on the <strong>Front face</strong>, with the solved triple along the <strong>Up layer</strong>.</p>
          <p>Place the remaining triangles of the triple’s colors on the <strong>Left and Right faces</strong> as shown: all three triangles on the Left face should be the same color, and likewise on the Right.</p>
          <p>Also for Arrow-blocks, solve the other 2 triangles of the FC color with the large trap as well.</p>
          <div className="scramble-setup-tabs" role="tablist" aria-label="Setup type">
            {['arrow', 'fc+1'].map((mode, index) => <button type="button" role="tab" key={mode} id={`setup-tab-${mode}`}
              aria-selected={example === mode} aria-controls="scramble-setup-panel" tabIndex={example === mode ? 0 : -1}
              onClick={() => setExample(mode)} onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 'arrow' : event.key === 'End' ? 'fc+1' : index === 0 ? 'fc+1' : 'arrow';
                setExample(next); document.getElementById(`setup-tab-${next}`)?.focus();
              }}>{mode === 'arrow' ? 'Arrow block' : 'FC+1'}</button>)}
          </div>
          <div id="scramble-setup-panel" role="tabpanel" aria-labelledby={`setup-tab-${example}`}>
          {diagrams ? <div className="scramble-setup-pair">
            <figure><SetupDiagram pattern={diagrams.ordinary} title="Matching triplet setup" /><figcaption><strong>Matching triplet</strong><span>Arrow block / FC+1</span></figcaption></figure>
            <figure><SetupDiagram pattern={diagrams.pseudo} title="Flipped pseudo triplet setup" /><figcaption><strong>Flipped triplet</strong><span>Pseudo arrow block / Pseudo FC+1</span></figcaption></figure>
          </div> : <p role="status">{error || 'Loading diagrams…'}</p>}
          </div>
          <div className="scramble-guide-notice"><strong>Important</strong><span>You must put the duplicated triangles as shown before scrambling. This lets the scramble sequence place them in a special formation that makes the intended pieces easy to identify. Otherwise, you may confuse the pieces or end up solving an unintended case. Or just use a modified puzzle dedicated for training :)</span></div>
        </>}
        {slide === 2 && <>
          <p>Here is what a scrambled Arrow-Block on an unmodified FTO looks like. Drag the representation below to look around the puzzle. </p>
          <p>The key thing to notice here is the two unwanted triangles of each color <strong>finish together on the same face</strong> and they are <strong>marked with a "×"</strong> in this diagram. After scrambling you wanna locate these pairs, and plan your solutions ignoring them. </p>
          <p>The intended triangle is elsewhere, without a same colored twin in its face.</p>
          {arrowExample ? <ScrambleGuideExample example={arrowExample} palette={palette} /> : <p role="status">{error || 'Loading example…'}</p>}
        </>}
        {slide === 3 && <>
          <ul className="scramble-guide-checklist">
            <li><strong>Restore starting setup each time:</strong> Make sure you rebuild the starting setup each time before scrambling and not scramble right away after solving the previous case.</li>
            <li><strong>Hold the puzzle correctly:</strong> Put your center on <strong>Front</strong>. For Arrow block/FC+1, put the matching or flipped triple along the <strong>Up</strong> layer before scrambling.</li>
            <li><strong>Keep track of the intended pieces:</strong> Find the unwanted pairs after scrambling, then follow the same intended pieces throughout your solve. The unintended triangles will not remained paired the whole solve. Make sure you plan your entire solve in inspection or else you'll most probably not be able to keep track of everything.</li>
          </ul>
        </>}
        {slide === 4 && <>
          <p>A dedicated training FTO lets you spend more time solving and less time tracking duplicate triangles and do massive set up rituals.</p>
          <ul className="scramble-guide-rules">
            <li><strong>Quick, temporary mod:</strong> use opaque tape to mask the unwanted pieces, or mark the intended pieces.</li>
            <li><strong>Replacement pieces:</strong> swap unwanted triangles for black 3D-printed pieces or distinguishable triangles from another orbit or a spare FTO.</li>
          </ul>
          <p>Keep the intended pieces in place. The same scrambles work with or without the unwanted twins.</p>
        </>}
      </section>
    </div>
    <footer className="scramble-guide-navigation">
      <button type="button" onClick={() => setSlide(slide - 1)} disabled={slide === 0}>Previous</button>
      <nav aria-label="Guide slides">{titles.map((title, i) => <button type="button" key={title} aria-label={`Slide ${i + 1}: ${title}`}
        aria-current={slide === i ? 'step' : undefined} onClick={() => setSlide(i)} />)}</nav>
      <span className="scramble-guide-page" aria-live="polite">{slide + 1} / {titles.length}</span>
      <button type="button" className="solve" onClick={next}>{slide === titles.length - 1 ? 'Done' : 'Next'}</button>
    </footer>
  </dialog>;
}

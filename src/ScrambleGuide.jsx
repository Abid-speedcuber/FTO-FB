import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { FACES, solved, physicalGroups, names } from './model/fto.js';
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
    <title>{title}. Crosses identify unwanted duplicate centers.</title>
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

export default function ScrambleGuide({ training, onClose }) {
  const dialog = useRef(), [catalog, setCatalog] = useState(null), [error, setError] = useState(''),
    baseMode = training.mode.replace('pseudo-', ''),
    [example, setExample] = useState(baseMode === 'fc+1' ? 'fc+1' : 'arrow');
  useEffect(() => {
    dialog.current.showModal();
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}cases/manifest.json`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Could not load setup diagrams.'); return response.json(); })
      .then(setCatalog).catch((e) => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, []);
  const diagrams = useMemo(() => {
    if (!catalog) return null;
    const palette = training.scramblePalette ?? Array.from({ length: 8 }, (_, i) => i),
      paint = (pattern) => pattern.map(([slot, color]) => [slot, palette[color]]),
      definition = catalog.modes[example];
    return { ordinary: paint(definition.displayTarget), pseudo: paint(definition.target) };
  }, [catalog, example, training.scramblePalette]);
  const pseudo = training.mode.startsWith('pseudo-');
  return <dialog ref={dialog} className="scramble-guide" aria-labelledby="scramble-guide-title" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) {
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.current.close();
    } }}>
    <header className="scramble-guide-heading">
      <h2 id="scramble-guide-title">Using this scramble</h2>
      <button type="button" autoFocus className="settings-close" aria-label="Close scramble guide" onClick={() => dialog.current.close()}>×</button>
    </header>
    <div className="scramble-guide-body">
      <p>For a physical FTO, start from the formation shown below and keep the same hold while scrambling. The result matches the virtual puzzle’s initial CIF view.</p>
      <p className="scramble-guide-current">Current case: <strong>{names[training.color]} · {baseMode === 'center' ? 'First center' : `${pseudo ? 'Pseudo ' : ''}${baseMode === 'arrow' ? 'arrow block' : 'FC+1'}`}</strong></p>

      <section>
        <h3>A dedicated training cube is easier</h3>
        <p>Arrow block and FC+1 use specific physical centers. Extra centers of the same color make them harder to follow, so making those unwanted pieces visually different is helpful.</p>
        <ul>
          <li><strong>3D-printed black pieces:</strong> replace the unwanted duplicate triangular centers marked × in the diagrams. Keep the intended centers in the exercise.</li>
          <li><strong>Donor pieces:</strong> swap the unwanted centers with distinguishable triangles from the other orbit or a spare FTO. They serve the same purpose as the black replacements.</li>
          <li><strong>Opaque tape:</strong> cover or mark the intended pieces, or mask the pieces outside the exercise. Either convention works; use it consistently. If you cover an intended piece’s color, mark which color it represents.</li>
        </ul>
        <p>First-center training uses all three centers of the selected color, so there is no duplicate-center selection to make for that mode.</p>
      </section>

      <section>
        <h3>Start in this hold</h3>
        <p>Keep <strong>F at the front, L on the left, and R on the right</strong>, exactly as in these diagrams. The ordinary setup has the matching triplet with its block-color sticker facing F. The pseudo setup uses the different, flipped triplet shown on the right.</p>
        {baseMode === 'center' && <figure className="scramble-center-setup">
          <SetupDiagram pattern={training.scrambleIntended} title="Your first-center starting setup" />
          <figcaption>Your first-center setup: all three selected-color centers and all three first-center edges are intended.</figcaption>
        </figure>}
        <label className="scramble-example-picker">Triplet setup examples
          <select aria-label="Setup diagram type" value={example} onChange={(event) => setExample(event.target.value)}>
            <option value="arrow">Arrow block</option><option value="fc+1">FC+1</option>
          </select>
        </label>
        {diagrams ? <div className="scramble-setup-pair">
          <figure className={!pseudo && baseMode === example ? 'current-setup' : ''}>
            <SetupDiagram pattern={diagrams.ordinary} title={`Matching ${example === 'arrow' ? 'arrow block' : 'FC+1'} triplet setup`} />
            <figcaption><strong>Matching triplet</strong><span>{!pseudo && baseMode === example ? 'Your current starting formation' : 'For ordinary Arrow block / FC+1'}</span></figcaption>
          </figure>
          <figure className={pseudo && baseMode === example ? 'current-setup' : ''}>
            <SetupDiagram pattern={diagrams.pseudo} title={`Flipped pseudo ${example === 'arrow' ? 'arrow block' : 'FC+1'} triplet setup`} />
            <figcaption><strong>Flipped pseudo triplet</strong><span>{pseudo && baseMode === example ? 'Your current starting formation' : 'For Pseudo arrow block / Pseudo FC+1'}</span></figcaption>
          </figure>
        </div> : <p role="status">{error || 'Loading setup diagrams…'}</p>}
        <p className="scramble-diagram-key"><strong>× = unwanted duplicate center.</strong> Every other colored piece belongs to the exercise. Dark pieces are irrelevant. The colors follow your selected case.</p>
        <p>You do not need to solve the rest of the cube. Only the colored pieces and the starting duplicate-center positions shown here matter.</p>
        <p>Before scrambling, all three centers of each relevant color are on the same face. The × marks tell you which two to replace, mask, or ignore. In FC+1, <strong>all three block-color centers are intended</strong>; only the two side-center colors have unwanted pairs.</p>
      </section>

      <section>
        <h3>Using an unmodified FTO</h3>
        <p>On a modded or marked cube, follow your intended pieces directly. The twin-counting step below is only needed when the duplicates still look alike.</p>
        <ol>
          <li><strong>Restore the starting formation before every scramble.</strong> Use the same intended physical pieces each time. Do not apply the next scramble directly to the previous case’s ending state.</li>
          <li><strong>Choose the edges at the front.</strong> Arrow block uses the two edges at the front-left and front-right of F. First center and FC+1 also use the third first-center edge shown in their setup.</li>
          <li><strong>Match the selected triplet.</strong> Use the matching triplet for an ordinary exercise, or the pictured flipped triplet for a pseudo exercise. A pseudo triplet is intentional, but is the wrong setup for an ordinary case.</li>
          <li><strong>Apply the scramble in the shown hold.</strong> One letter is a 120° face turn; a prime means the inverse direction. Keep the puzzle in that hold throughout the sequence. The scramble is at least nine turns, so you are not simply scrambling with the inverse of the short solution.</li>
          <li><strong>Identify the intended centers immediately afterward.</strong> For each relevant Arrow-block center color, the two unwanted centers finish together on one face. The intended center is on a different face, without a same-color center twin. In FC+1 this rule applies only to the two side colors; all three block-color centers remain intended. In First center, all three selected-color centers remain intended.</li>
          <li><strong>Follow those same pieces during your solve.</strong> The pair can split as you turn. That does not turn an unwanted center into an intended one. Rebuild the original starting formation with those same intended pieces before using another scramble.</li>
        </ol>
      </section>

      <section className="scramble-identity-note">
        <h3>The intended pieces never change identity</h3>
        <p>The scrambler tracks the intended centers separately from their unwanted twins. It does not exchange them just because their colors match. Replacing the unwanted centers with black or donor pieces, covering them, or ignoring their colors leaves the intended case unchanged.</p>
        <p>The unwanted-pair placement is an identification aid for an unmodified cube. You do not need those pairs to solve the exercise, and you do not need to keep them together while solving.</p>
      </section>
    </div>
  </dialog>;
}

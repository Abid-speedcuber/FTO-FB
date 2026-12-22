import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { PuzzleViewer } from './vendor/puzzle-viewer.js';
import { FACES } from './model/fto.js';
import { normalOf } from './model/puzzle.js';
import { guideExampleParts } from './guide-example.js';

export default function ScrambleGuideExample({ example, palette }) {
  const host = useRef(), viewer = useRef(), marks = useRef([]),
    [error, setError] = useState(''), parts = useMemo(() => guideExampleParts(example, palette), [example, palette]);
  useEffect(() => {
    const resources = [];
    let canvas;
    const ignoreWheel = (event) => event.stopImmediatePropagation();
    try {
      const puzzle = new PuzzleViewer(host.current, { showBackStickers: true });
      viewer.current = puzzle;
      puzzle.controls.zoom = () => {};
      canvas = puzzle.renderer.domElement;
      canvas.addEventListener('wheel', ignoreWheel, { capture: true, passive: true });
      puzzle.resize(); puzzle.setPuzzle(3, parts.state, parts.all);
      const circle = new THREE.CircleGeometry(0.12, 20), cross = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.06, -0.06, 0), new THREE.Vector3(0.06, 0.06, 0),
        new THREE.Vector3(-0.06, 0.06, 0), new THREE.Vector3(0.06, -0.06, 0),
      ]), white = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
        black = new THREE.LineBasicMaterial({ color: '#000000' });
      resources.push(circle, cross, white, black);
      for (const sticker of parts.state.filter((s) => parts.unwanted.has(s.id))) {
        const normal = new THREE.Vector3(...normalOf(sticker)).normalize(), center = new THREE.Vector3();
        for (const vertex of sticker.vertices) center.add(new THREE.Vector3(...vertex).multiplyScalar(2 / 9));
        const face = FACES.findIndex((f) => f.normal.every((v, i) => v === normalOf(sticker)[i]));
        for (const [parent, side] of [[puzzle.scene, 1], [puzzle.projection.activeMeshes.find((m) => m.userData.face === face), -1]]) {
          if (!parent) continue;
          const mark = new THREE.Group(), background = new THREE.Mesh(circle, white), ink = new THREE.LineSegments(cross, black);
          ink.position.z = side * 0.002;
          mark.add(background, ink); mark.position.copy(center).addScaledVector(normal, side * 0.018);
          mark.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
          parent.add(mark); marks.current.push(mark);
        }
      }
      puzzle.renderer.domElement.setAttribute('aria-label', 'Orbitable scrambled Arrow block');
      puzzle.draw();
    } catch (e) { setError(`3D example unavailable: ${e.message}`); }
    return () => {
      canvas?.removeEventListener('wheel', ignoreWheel, true);
      marks.current.forEach((mark) => mark.removeFromParent()); marks.current = [];
      viewer.current?.dispose(); viewer.current = null;
      resources.forEach((resource) => resource.dispose());
    };
  }, [parts]);
  return <div className="scramble-guide-example">
    <div className="scramble-guide-stage" ref={host} />
    {error && <p role="alert">{error}</p>}
  </div>;
}

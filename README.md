# FTO / First block

A local React + Vite application for finding **all shortest FB, FC+1, Arrow, and First center solutions** for any of the eight colors. No backend, account, or hosted solver is needed.

```sh
npm install
npm run dev
```

Open the printed local URL (normally http://127.0.0.1:5173).

```sh
npm test
npm run build
```

Select one or more colors using the round checkboxes. Search compares their goals at the same depth and shows every solution tied for the **shortest length across the selected colors**; longer per-color solutions are omitted. Each card identifies its color. A color/algorithm pair remains a separate card when one sequence solves more than one selected color, so its piece view is unambiguous.

## Block and move definitions

The first block uses the exact `builtinPatterns()` definition from the neighboring FTO-simulator. There are three choices of the omitted triple. Each choice can finish in **12 reachable poses: four orbit faces × three orientations**. All 36 targets are searched together; there is no fixed final orientation or required omitted triple.

**FC+1** solves the six-piece first center plus one triplet (one corner and two centers): **9 physical pieces / 15 stickers**. It searches all three triplet choices and all 12 poses. FB instead solves the first center plus two triplets (12 pieces). The mode selector switches between these goals; search tables are cached separately for each color and mode.

**Arrow** solves the six-piece top of FC+1: one corner, its two adjacent edges, and three centers (11 stickers). The bottom edge and two bottom centers are unconstrained. It searches all three arrows around the selected color in all 12 poses.

**First center** solves three edges and the block color’s three centers (6 pieces / 9 stickers), in any of the 12 orbit poses. Corners and other-orbit centers are unconstrained.

**Pseudo Arrow** and **Pseudo FC+1** use the same attachment shapes as Arrow and FC+1. At each slot, any of the three triplets containing the selected color may be placed in either orientation: six possibilities. Each triplet must remain internally formed (its two centers match its corner), but it need not match the surrounding first-center pieces. All three slots and all 12 orbit poses are searched together.

A finished block has 12 physical pieces (21 stickers). In Solver, the viewer defines all **18 relevant physical pieces (30 stickers)** for the selected card’s color: three corners, three edges, three block-color centers, and nine centers from the other orbit. These identities stay visible throughout playback, including pieces outside the solved target. Other pieces remain dark gray with pitch-black outlines. Pressing Solve immediately displays the scramble with the relevant pieces for all searched colors. Selecting a card narrows visibility to that card’s color. First center mode defines only its six relevant pieces (three edges and three centers, nine stickers), both before card selection and throughout playback. Case-list previews define only their pattern’s pieces. The initial and reset camera use the simulator’s CIF hold.

Both directions of the 120° turns on U, R, F, L, B, D, BR, and BL cost one move. Scramble input, printed solutions, playback all use conventional **CIF/csTimer notation**, mapped explicitly to the simulator’s internal geometric faces. Scramble notation accepts whitespace-separated face turns, case-insensitively, with a prime (straight or curly) or `2` for the inverse direction. Rotations, wide turns, comments, and nested algorithm notation are not accepted. An empty scramble is the solved puzzle.

## Exact search

The browser worker builds small exact projection graphs directly from the simulator's integer-lattice move permutations:

- Three distinguished edges: 1,320 states.
- Three interchangeable centers of the selected color: 220 states.
- The other center orbit: 369,600 color configurations.
- FB: two distinguished corners per omitted-triple choice, 120 states each.
- FC+1 and Arrow: one distinguished corner per choice, 12 states each.
- First center: no corner or other-center graph; these coordinates have one unconstrained state.

Multi-source breadth-first search produces exact distance databases for edges + selected centers, edges + corners for each block choice, and the other center orbit for each block choice. Sources include all 12 reachable poses, with unconstrained pieces filled in all legal ways. Arrow targets accept any position of the omitted edge and either of the two unused block-color centers; pruning and goal checks constrain only the six required pieces.

The lower bound is the minimum over block choices of the maximum of the corresponding projection distances. Iterative deepening starts at this admissible bound and checks the complete correlated target at leaves. It only removes consecutive turns of the same face, which cannot occur in a shortest sequence. There is no transposition pruning, commuting-order suppression, depth cap, or solution-count cap: all shortest sequences are retained, including commuting orders. The final move and solution counts appear only when the entire first successful depth is exhausted. Stopping terminates the worker and explicitly leaves enumeration incomplete.

These exact tables provide safe pruning without the false positives of a Bloom filter. They exhaust the abstract spaces instead of imposing a depth-eight cutoff. First preparation generally takes a few seconds. Graphs and distance tables are saved locally in **IndexedDB** (the tables are too large for the small `localStorage` quota) and reused after reloads and cancellation. Shared graphs are stored once across modes and colors. Cache keys include the storage format, move permutations, and goal definitions, so incompatible tables are rebuilt automatically. Saving is atomic; unavailable storage or quota failures fall back to solving in memory. Clearing this site’s browser data removes the saved tables. No tables are downloaded. Long searches and very large result sets can still be expensive, especially on mobile; results stream in batches and render 60 cards per page.

The **Back stickers** toggle borrows the offset rear-face sheets from FTO-simulator inspection mode, preserving the dark-gray undefined pieces and pitch-black outlines. Sheets follow camera orbit and rotate with their corresponding layers throughout each animated turn.

The virtual FTO supports drag-to-orbit, zoom, automatic card playback, pause, step forward/back, speed selection, reset view, and facing the completed block.

## Validation

The Node tests compare all 72 sticker destinations for all 16 turns against a frozen independent csTimer cubie reference, reproduce the reported scramble and replay every solution through that reference, and check inverse/order-three moves, notation, the complete candidate pool and card-specific piece masks, all colors and all 12 poses, agreement with an independent exhaustive shallow solver (including the complete solution set), and replay of longer-scramble solutions against the original simulator block detector.

## View-relative solutions

Solution cards and the playback timeline follow the virtual FTO’s current CIF/EIF hold as you orbit or roll it. Copy all uses the same displayed notation. The scramble input always uses the labeled CIF convention. The solution summary shows the searched scramble in CIF even when the editable input has changed, plus an editable hold marker such as `{U,BR}`. Hold markers name the original CIF faces at U and F; valid edits snap the viewer immediately. The braces are fixed outside the editable text. Incomplete or invalid edits leave the view unchanged and are marked red on blur; orbiting clears any text selection and restores the live camera hold. Resetting the viewer to CIF restores the original move names. The underlying search paths and animated physical turns remain canonical, so changing the camera does not restart playback or alter solutions. Case-list cards use their own live viewer’s hold; inactive static previews use the home CIF hold. This uses the simulator’s 48-hold camera detection and the same face-name remapping approach as FTO-alg-finder.

## Solver filters

Each selected color has its own filters. Arrow block and FC+1 choose a triplet; FB chooses the excluded triplet. Pseudo modes choose a relative edge-color slot and one of six ordered triplets. For example, Red–Blue means the space between those edges wherever they move, rather than a fixed face or corner. The triplet’s two center colors are listed in the slot’s edge-color order, distinguishing its two orientations. First center has no filters. Face and global orientation remain unrestricted.

Solve first finds the unrestricted optimal depth and immediately applies the chosen filters. If none match, **Search deeper** continues beyond the completed depth. Every completed depth retains all shortest algorithms for every newly reached slot/triplet category, including categories outside the current filter. Categories already solved at a shorter depth are skipped in later depths. Changing filters selects the shortest matching cached results, and repeated searches reuse them. Results across modes and color selections stay cached for the same scramble; solving a different scramble clears this memory. Goal variants satisfied by the same algorithm are retained together, so a solution is never lost just because its first reported formation did not match a filter. Existing PDBs remain admissible for the restricted goal sets.

## Saved sessions

The current Solver session is saved locally: draft scramble, chosen mode/colors, last searched scramble, solution cards, selected card/result page, filter choices, deeper category results, and solver status. Reload restores the viewer’s camera, exact playback position (including a paused turn), speed, and back-sticker setting, with playback paused. Goal descriptions are deduplicated in storage to keep result lists compact. A search interrupted by reload retains its partial results and is marked incomplete; press Solve to search again. App view and Case list type/distance/page also persist. These preferences use local storage, separately from the solver’s IndexedDB pruning tables.

## Case list

Choose **Case list** in the top-bar dropdown, then choose Arrow block, Pseudo arrow block, FC+1, Pseudo FC+1, or Center and a separate 1–4 move distance. Each page contains 20 JSON entries, with a derived mirror card beside each entry (consecutive cards on narrow screens). Every pair shows the original on the left and its mirror on the right. Only one focused card creates a live orbitable/animated viewer. Visible static thumbnails are generated gradually by one shared renderer and kept in a bounded cache; offscreen cards do not allocate renderers.

`public/cases/<type>/<depth>.json` contains the precalculated entries, one object per line. Edit `name` to label recognizable patterns and reorder objects to change their display order. The UI never sorts the records. Version 4 stores the initial defined sticker `state` and a `solutions` array whose objects contain `algorithm`, a compatible `goal` index, a normalized `hold`, and `kind` (`primary` or `flipped`). Goal patterns are in the manifest. Ordinary diagrams display the matching triplet with white facing front; pseudo diagrams retain the pictured purple–blue flipped triplet. This changes the triplet’s displayed colors without changing its move dynamics. Mirrors are derived using R ↔ L′, BR ↔ BL′, and direction reversal for U/D/B/F; they are not saved separately.

Regenerate with `npm run generate:cases`. Existing names and edited order are preserved by case equivalence, with new entries appended; names from merged records are retained together. BFS seeds are fixed in the pictured F-face/top position: white/red and white/purple edges with the purple/blue triplet flipped for Arrow and FC+1. Undefined pieces are absent from the partial state. The three white centers in Center and FC+1 are interchangeable; Arrow has only one white center. List depth and shorter-state rejection use ordinary completions only: the pictured triplet orientation on any compatible face or slot (12 Arrow, 36 FC+1, 12 Center goals). Undefined pieces can never substitute.

Cases are deduplicated under regrips and mirrors in every category. Center also treats cyclic relabelings of the three edge colors as equivalent, preserving their cyclic order. Generation starts with R for Center (its mirror supplies the other direction), R/R′/L/L′/U/U′ for Arrow, and R/R′/L/L′/D/D′/U/U′ for FC+1. For each retained initial state, an exact bidirectional search collects all optimal ordinary solutions, followed by all optimal opposite-triplet-orientation solutions when those take the same or fewer moves. A four-move ordinary case stays in the four-move list even if its flipped pseudo finish takes three moves; the shorter finish appears on the same card, labeled with its length and “flipped”. Already-formed flipped goals are shown as zero-move alternatives. Adjacent swaps that commute on the defined pieces collapse to one alternative. Other shortest routes stay together on the card, including routes that finish on a different face. Previews and algorithm selection use the home CIF hold. Pressing Play animates the camera into the selected algorithm’s hold before its moves begin, without changing the initial case. Center solutions normalize clockwise endings to L and counterclockwise endings to R′; Arrow and FC+1 holds put the completed triplet at the top of the front face.

Pseudo lists use the earlier shortest-depth rule across both triplet orientations: shorter flipped finishes remove a case from that depth, and all retained alternatives have the listed length. Stored mirror-pair counts for distances 1/2/3/4 are Arrow **3/26/226/1776**, Pseudo arrow **3/25/218/1695**, FC+1 **4/41/456/4804**, Pseudo FC+1 **4/40/450/4695**, and Center **1/9/82/556**. An independent unrestricted search verifies the Center counts, including seven self-mirror four-move cases.

## Trainer

Choose **Trainer** in the app menu, then Centers, Arrow block, Pseudo arrow block, FC+1, or Pseudo FC+1. Mix the 3/4/5 mover checkboxes or choose Any depth. Cases use only the defined pieces, with one or two selected colors, a random legal orbit face and orientation, and the default CIF camera hold. Completion accepts every compatible formation on any face, rather than comparing the entered moves against a saved algorithm. Ordinary training requires the matching triplet orientation; pseudo training also accepts its flipped orientation. Undo and Retry let you correct an attempt; Previous/Next case navigate the case history without requiring a solve. Once solved, Space opens the next case and Backspace retries. A persistent worker prepares one upcoming case and its physical-cube scramble while you train, reusing search tables and catalog data. Ready cases open without a loading screen; changing training type, move lengths, or colors cancels outdated preparation. Show solution opens a move timeline with play/pause, previous/next move, and reset controls. Playback matches the Solver speed and can resume a partially animated turn.

Three- and four-movers sample the corresponding ordinary or pseudo case-list JSON and its mirrors. A shorter flipped finish disqualifies a case from an exact-depth pseudo drill, while ordinary drills retain it if no shorter ordinary solution exists. Five-movers add a random neighboring turn to a four-mover, rejecting candidates solvable in four or fewer turns, including slice and wide turns. An exact multi-source two-turn reverse frontier and forward search certify the depth without a full depth-four table. Generation runs in a separate worker. Any depth uses random 1–30-turn scrambles without a solve limit. It plans a shortest face-turn solution using the same projection-distance pruning and IDA search engine as Solver, specialized to the highlighted pieces so undefined pieces cannot substitute. The hint reports that planned solution length, not the scramble length. Exact-depth hints report the true minimum using the same outer, slice, and wide turns available in the virtual puzzle, each costing one move. Camera rotations cost zero.

The optional physical-cube scramble appears centered above the virtual puzzle. It always contains at least nine face turns after adjacent/commuting cancellations are simplified, and its first turn must change a tracked physical piece (an intended piece or an unwanted center pair); this is rechecked after simplification. Generation walks 5–7 random turns from the starting formation, then uses projection-pruned IDA search to connect to the requested case. Each connector has a 100 ms time limit and a 150,000-node limit; failed walks are retried up to 200 times. Exact two-projection tables and a combined center/duplicate-pair table constrain the search. The fixed starting formation has the relevant pieces on F/L/R; white training keeps the pictured red/purple edge colors. Ordinary diagrams use the matching triplet, and pseudo diagrams use the original flipped triplet. The displayed pose is chosen before scramble generation, so applying the scramble from that fixed setup produces the exact virtual case in its initial CIF view, without a regrip.

For Arrow training, the two unwanted centers of each relevant color finish together on one face, apart from the intended center. FC+1 uses all three block-color centers, so only the other two center colors need unwanted pairs. First-center training adds no pairing constraints. The search tracks the intended centers and unwanted pairs independently even when they share paint colors, and does not constrain undefined pieces. Virtual practice remains primary: the scramble is additional information, without a separate physical mode. Back stickers is below Toggle keyboard popup, and the keyboard layout name is at the bottom right of the puzzle area, above the controls divider.

Click the scramble to open the physical-cube guide. It includes color-matched diagrams of the ordinary and flipped pseudo setups, marks the unwanted centers with ×, explains the hold and reset procedure, and covers black printed replacements, donor centers from another orbit or spare FTO, and opaque tape on either group. The guide distinguishes First center and FC+1’s three intended block-color centers from Arrow’s single intended center. Native modal focus, Escape, and backdrop dismissal work without triggering Trainer moves. A regression test replays the same scramble using physical sticker identities with duplicate centers erased, black, or donor-colored, proving that those pieces cannot substitute for intended centers.

The virtual FTO reuses the simulator's geometry, renderer, orbit controls, rotation actions, and keyboard engine. Gesture mode and swipe biases follow FTO-simulator’s saved settings and update live. Swipe mode turns layers by dragging pieces; legacy mode turns faces by clicking/tapping and orbits by dragging. Only the selected mode is active. Keyboard profiles are read directly from the simulator's `master-fto-keyboard-v2` storage (3×3 profile), with live refresh on storage changes and window focus. Trainer never writes keyboard profiles. Edit bindings in **FTO-simulator → 3×3 → Settings**. Both apps must share the same FTOers origin/browser; separate development ports or standalone domains have separate local storage. The keyboard popup shows actions on physically staggered keycaps and supports mouse/touch dragging, proportional resizing with a fixed aspect ratio, and interactive keys. Bound keyboard actions take priority over focused page controls. The Trainer viewer keeps its zoom while orbiting and allows rear stickers to clip outside the canvas. Its placement and training type, selected colors, depth selection, and hints persist locally; each visit starts a new puzzle.

## Source and license

This project is GPL-3.0-only. The integer-lattice geometry, phase patterns, and Three.js viewer modules in `src/model/` and `src/vendor/` are adapted from the neighboring **FTO-simulator** project. The solver architecture also draws on the pruning and iterative-deepening approach in **FTO-alg-finder**. The undefined-piece masking, rear-face sheets, and buffer allocation correction are local viewer modifications. See [LICENSE](LICENSE).

Frontend changes stay local until the owner has hand-tested and explicitly requests deployment, as required by the parent workspace's `AGENTS.md`.

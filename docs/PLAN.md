# CAD Wind Tunnel plan

A website where someone uploads a 3D/CAD model and watches it sit in a virtual wind sphere, with streamlines flowing around it, a pressure map painted on its surface and live readouts for drag.

## What real wind tunnels look like (and what we borrow)

- Test section: a long rectangular chamber with glass walls and a turntable. We do not copy it: the model sits fixed at the centre of a translucent sphere with a lat/long grid, and the wind direction is a point you click on the sphere.
- Smoke visualization: smoke rakes release thin streams in front of the model so you can see the air split and curl around it. We draw streamlines, coloured by how much the model disturbs the air.
- Pressure-sensitive paint / CFD heat maps: red where air hits hard (high pressure), blue where it speeds up (low pressure). We color the model's surface the same way.
- Control room panel: airspeed, wind direction (azimuth and elevation, by clicking the sphere or with sliders), and a balance readout (drag force). We put these in a side panel.

## Physics scope

Real wind tunnel results need computational fluid dynamics (CFD), which is far too heavy for a browser draft. Phase 1 solves potential flow numerically around the real shape (the model is turned into the wind frame, voxelized on a grid covering the sphere and some run-up, and solved in a background worker; the lines are cut to the sphere and turned back), plus a surface pressure estimate from each face's angle to the wind. If the solve fails, the first-draft flow around an ellipsoid fitted to the bounding box is used. It reacts to the model's size and orientation. Faces past about 90 degrees from the wind blend to a constant base suction (separated flow) and the streamline colour behind the model is raised by a simple wake estimate; this is a visual approximation, not a true wake or turbulence. The numbers are not engineering results, and the UI says so.

## Phases

### Phase 1: simple draft (this PR)
1. Scaffold: Vite + React + TypeScript + three.js (react-three-fiber). Runs entirely in the browser, no backend, nothing saved.
2. Upload: one model at a time, drag-and-drop or file picker. Accepts `.stl`, `.obj`, `.glb`, `.ply`, up to 50 MB. A new upload replaces the old one.
3. Sphere room: a translucent sphere with a grid, the model auto-centered at the origin and scaled to fit, a click target for the wind origin.
4. Flow visualization: streamlines from potential flow solved around the real shape on a voxel grid in a worker, coloured green to red by how much the model changes the air speed (the animated particles were removed).
5. Pressure map on the model surface.
6. Control panel: wind speed, wind direction (azimuth and elevation), model units (mm / cm / m / in), drag coefficient guess; readouts for frontal area, dynamic pressure and estimated drag force.
7. Tests for the pure logic (upload validation, flow field, pressure, drag math).

### Phase 2: real CAD formats
- Done: STEP / IGES support via OpenCASCADE compiled to WebAssembly (`occt-import-js`), loaded on demand since it is several MB.
- Done: STEP/IGES parsing runs in a Web Worker with a 60 second watchdog.
- Remaining: B-rep (`.brep`) import if users ask for it.
- Remaining: better frontal area: rasterize the model's silhouette instead of using the bounding box.

### Phase 3: better physics
- Run a real solver server-side (OpenFOAM in a container, or a GPU lattice-Boltzmann solver) as an async job. The browser uploads, polls for the result, and shows the computed flow field.
- Alternatively, a WebGPU lattice-Boltzmann solver in the browser for coarse but genuine CFD.

### Phase 4: accounts and storage
- Sign-in with Neon Auth. Email sign-up and sign-in are built; Google comes later.
- Up to 5 saved models per signed-in user, stored in Amazon S3 with presigned URLs, so files never pass through our API. Users can switch between them, rename them, change their unit and delete them. Nothing else is saved.
- Done: wind direction control (a full 360 degree turn plus tilt). The model stays fixed at the centre of the sphere; the solver works in the frame where the wind blows along +X and the lines are turned back for display. The flow model is the same approximation, and it does not capture high-angle effects such as stall or vortex shedding. It does not depend on accounts.
- The design is in [ACCOUNTS.md](ACCOUNTS.md). The app keeps working without an account.

## Open questions
- Which CAD formats do users actually have? If most are STEP files from SolidWorks or Fusion, Phase 2 should come early.
- Is the goal education and intuition (Phase 1 physics is fine) or design decisions (needs Phase 3)?

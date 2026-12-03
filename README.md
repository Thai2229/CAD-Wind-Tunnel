# CAD Wind Tunnel

Upload a 3D model and watch it sit in a virtual wind tunnel: streamlines flow around its real shape and are colored by how much the model disturbs the air, the surface is colored by pressure, and a control panel shows frontal area, dynamic pressure and estimated drag.

Everything runs in the browser. The file is read locally and never uploaded, and nothing is saved.

## Supported files

One model at a time, up to 50 MB: `.stl`, `.obj`, `.glb`, `.ply`, `.step`/`.stp` and `.iges`/`.igs`. STL, PLY, STEP and IGES are treated as Z-up (the usual CAD export) and rotated upright. GLB defaults to meters, the others to millimeters; change the unit in the panel if your model differs.

STEP and IGES files are converted to a triangle mesh in your browser with occt-import-js. It is about 7.6 MB of WebAssembly and is only downloaded when you drop a STEP or IGES file. STEP and IGES files are capped at 20 MB.

Parsing runs in a background worker, so a heavy file cannot freeze the page, and it is stopped with a friendly message if the reader takes more than 30 seconds to start or the parse takes more than 60 seconds. Dropping another file cancels a parse in progress. The library needs `'unsafe-eval'`, so only the worker script is allowed to use it: the page's content security policy has no `'unsafe-eval'`, and `vercel.json` sends a separate policy for the worker file (same-origin scripts and requests only). `vite preview` and `npm run dev` do not send that header; the worker still runs there because a worker script without its own policy is not restricted by the page's.

## About the physics

This is a visualization, not CFD. The streamlines come from a numerical potential-flow solution around the real shape: the model is turned into a voxel grid of the whole test section and the flow is solved on it in a background worker, so the air goes around the model and is squeezed between it and the tunnel walls. If that solve fails, an ellipsoid fitted to the model's bounding box is used instead. The surface pressure comes from each face's angle to the wind. The wind can come from any azimuth (a full 360 degrees) and elevation (-90 to 90 degrees). As in a real tunnel, the wind stays fixed and the model turns on its turntable and mount (the displayed model is scaled so it clears the glass at every angle, which makes elongated models look smaller than before, while all readouts still use the real size), so frontal area, the pressure map and the flow all follow the angle. It responds to size and angle and gives a feel for where air speeds up and where it piles up. Faces turned more than about 90 degrees from the wind switch to a constant suction pressure, like separated flow, and the streamline colour behind the model is raised by a simple wake estimate. That is a visual approximation: there is no real turbulence and no true wake, nothing captures high-angle effects such as stall or vortex shedding, and the drag number still depends on the Cd you enter. See [docs/PLAN.md](docs/PLAN.md) for how real solvers fit in later.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Optional accounts (email sign-up with a 6 digit code, sign-in, password reset and Google) show up only when the server reports they are set up (`GET /api/auth-config`). On a static deploy, or with `npm run dev` and no `.env.auth.local`, there is no account section and the tunnel works exactly the same. See `.env.example` and `docs/ACCOUNTS.md`.

Other scripts: `npm test` (vitest), `npm run lint` (oxlint), `npm run build`, `npm run preview`.

## Third-party notices

STEP and IGES import uses [occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1), which is built on [Open CASCADE Technology](https://dev.opencascade.org/) (LGPL-2.1 with the OCCT exception). The library is bundled unmodified as a separate WebAssembly file; the license texts ship in `node_modules/occt-import-js/dist/`.

## License

MIT, see [LICENSE](LICENSE). Third-party components keep their own licenses, listed above.

## Layout

- `src/lib/`: pure logic with tests (upload validation, flow field, aero math, model loading)
- `src/components/`: the three.js scene and the control panel
- `docs/PLAN.md`: roadmap (real CFD, accounts and S3 storage)
- `docs/DEPLOYMENT.md`: Vercel setup, branch flow and the S3 plan
- `docs/ACCOUNTS.md`: sign-in and saved-models design (Neon Postgres, Neon Auth, S3), and what is built
- `db/migrations/`: SQL for the saved-models tables

# CAD Wind Tunnel

Upload a 3D model and watch it sit at the centre of a virtual wind sphere: streamlines flow around its real shape and are colored by how much the model disturbs the air, the surface is colored by pressure, and a control panel shows frontal area, dynamic pressure and estimated drag.

Everything runs in the browser. The file is read locally. Nothing is uploaded or saved unless you sign in and press Save; dropping a file never sends it anywhere.

## Supported files

One model at a time, up to 50 MB: `.stl`, `.obj`, `.glb`, `.ply`, `.step`/`.stp` and `.iges`/`.igs`. STL, PLY, STEP and IGES are treated as Z-up (the usual CAD export) and rotated upright. GLB defaults to meters, the others to millimeters; change the unit in the panel if your model differs.

STEP and IGES files are converted to a triangle mesh in your browser with occt-import-js. It is about 7.6 MB of WebAssembly and is only downloaded when you drop a STEP or IGES file. STEP and IGES files are capped at 20 MB.

Parsing runs in a background worker, so a heavy file cannot freeze the page, and it is stopped with a friendly message if the reader takes more than 30 seconds to start or the parse takes more than 60 seconds. Dropping another file cancels a parse in progress. The library needs `'unsafe-eval'`, so only the worker script is allowed to use it: the page's content security policy has no `'unsafe-eval'`, and `vercel.json` sends a separate policy for the worker file (same-origin scripts and requests only). `vite preview` and `npm run dev` do not send that header; the worker still runs there because a worker script without its own policy is not restricted by the page's.

## About the physics

This is a visualization, not CFD. The model sits still at the centre of a sphere. Click or tap any point on the sphere (or use the azimuth and elevation sliders and the presets) to choose where the wind comes from; drag to look around without changing the wind. The streamlines come from a numerical potential-flow solution around the real shape: the model is turned into the frame where the wind blows along +x, voxelized on a grid covering the sphere plus some run-up, and solved in a background worker, so the air goes around the model. The lines are cut to the sphere and turned back into the model's frame. If that solve fails, an ellipsoid fitted to the model's bounding box is used instead. The surface pressure comes from each face's angle to the wind. The wind can come from any point on the sphere (azimuth 360 degrees, elevation -90 to 90 degrees); frontal area, the pressure map and the flow all follow it. The displayed model is scaled so its half diagonal is the same for every file, while all readouts still use the real size. Faces turned more than about 90 degrees from the wind switch to a constant suction pressure, like separated flow, and the streamline colour behind the model is raised by a simple wake estimate. That is a visual approximation: there is no real turbulence and no true wake, nothing captures high-angle effects such as stall or vortex shedding, and the drag number still depends on the Cd you enter. See [docs/PLAN.md](docs/PLAN.md) for how real solvers fit in later.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Optional accounts (email sign-up with a 6 digit code, sign-in, password reset and Google) show up only when the server reports they are set up (`GET /api/auth-config`). On a static deploy, or with `npm run dev` and no `.env.auth.local`, there is no account section and the app works exactly the same. See `.env.example` and `docs/ACCOUNTS.md`.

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

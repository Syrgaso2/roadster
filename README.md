# Roadster

Playable browser sim of the McGregor Roadster demo (15 October 2026).
Pick a trim, pick a run, and drive it.

## Run

Node 22.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:8080.

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run preview
```

`npm run preview` serves the production build on http://127.0.0.1:8081.
`npm run db:migrate` applies `migrations/` when `DATABASE_URL` is set. With no
database URL the app uses an embedded PGLite database instead.

## Controls

- W A S D drive. A gamepad left stick does the same.
- Shift or R2 boosts on the thrust and rocket trims.
- Space or L2 is lift.
- Q toggles suction. F toggles FSD.
- Arrows, or I J K L, point the nozzles.
- Escape pauses. A resumes, R restarts.
- Touch: the on-screen wheel, pedals, and vector pad.

## Configure

The sim drives with no extra setup. Auth ships off:
`.grok/app-env.json` sets `VITE_AUTH_ENABLED` to `false`. Copy `.env.example`
to `.env` when you want Postgres, federated sign-in, or your own STUN servers.
`npm run dev` / `build` / `preview` load `.env` for the server keys listed
there. Nothing in `.env` is shipped to the browser unless its name starts
with `VITE_`.

Sign-in talks to the Grok auth broker. Turn it on with
`VITE_AUTH_ENABLED=true` in `.grok/app-env.json`. The live-preview client id
is public (`grok_preview`). The client secret is `GROK_PREVIEW_CLIENT_SECRET`
and is not in the source tree. Deployed apps get their own
`GROK_AUTH_CLIENT_ID` / `GROK_AUTH_CLIENT_SECRET` instead.

## Car model

The game loads `public/models/roadster.glb`. The nose should point toward +Z.
GitHub’s web upload accepts files up to 100 MB.

That mesh is **Tesla Roadster 2.0 (Will be enchanced soon)** by Michael
(https://sketchfab.com/gmmichaelonearth), used under
[CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).
Source: https://sketchfab.com/3d-models/tesla-roadster-20-will-be-enchanced-soon-8d5da3904e434fc3830edf558cb9014d

The MIT license below covers this repository’s code. It does not replace the
model’s CC BY 4.0 terms. `public/draco/` is Google’s Draco decoder, vendored
so the mesh can load, and remains under the Apache License 2.0.

## License

MIT. Copyright 2026 Syrgaso2. See [LICENSE](LICENSE).

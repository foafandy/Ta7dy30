# Pose Engine

This FastAPI service implements the HTTP contract consumed by
`src/lib/verification/pose.ts`. It runs real MediaPipe Pose Landmarker inference;
there is no mock or fallback model.

## Requirements

- Python 3.9 or newer (Python 3.11+ is recommended for current package wheels).
- Homebrew FFmpeg on macOS, because the existing Next.js application extracts
  frames before calling this service.
- A MediaPipe Pose Landmarker Lite `.task` model.

## macOS setup

From the repository root:

```sh
brew install ffmpeg
python3 -m venv services/pose-engine/.venv
source services/pose-engine/.venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r services/pose-engine/requirements.txt
mkdir -p services/pose-engine/models
curl -fL \
  https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task \
  -o services/pose-engine/models/pose_landmarker_lite.task
```

The model file and virtual environment are ignored by this service's `.gitignore`.
The model URL is the official MediaPipe Pose Landmarker Lite download.

If `ffmpeg` is not on `PATH`, obtain its path with `command -v ffmpeg` and set
`FFMPEG_PATH` in the root `.env.local`; do not set it when `ffmpeg` is already
discoverable.

## Configure both services

Add these values to the existing root `.env.local` without replacing its other
settings. Generate one random token and use the exact same value for both
processes:

```sh
python -c 'import secrets; print(secrets.token_urlsafe(32))'
```

```dotenv
POSE_ENGINE=http
POSE_SERVICE_URL=http://localhost:8001/analyze
POSE_SERVICE_TOKEN=<same-random-token>
POSE_FRAME_COUNT=8
MEDIAPIPE_POSE_MODEL=<absolute-path-to-repository>/services/pose-engine/models/pose_landmarker_lite.task
```

`POSE_SERVICE_TOKEN` is server-side only. Do not prefix it with `NEXT_PUBLIC_` or
send it to browser code. The service reads the root `.env.local` when launched
with the command below; Next.js reads that file automatically.

## Run locally

Terminal 1, from the repository root:

```sh
cd services/pose-engine
../../services/pose-engine/.venv/bin/uvicorn app.main:app \
  --env-file ../../.env.local \
  --host 127.0.0.1 --port 8001
```

Terminal 2, from the repository root:

```sh
npm run dev -- --port 3001
```

Health check:

```sh
curl -f http://localhost:8001/health
```

The service validates the token and model at startup. It exits with a clear
error if the token is missing/too short or the model is missing/invalid.
`GET /health` reports service readiness; `POST /analyze` requires a Bearer token.

## Request contract and limits

`POST /analyze` accepts the existing Node.js request body:

```json
{
  "frames": [
    { "t": 0, "image_base64": "<JPEG base64>", "mime": "image/jpeg" }
  ]
}
```

The response contains one entry for every input frame. A detected person yields
all 33 landmarks in the standard MediaPipe Pose order; a frame with no person
returns `"landmarks": []`. Coordinates, z, visibility, and the original timestamp
come from MediaPipe; the service does not invent a pose.

Default limits are 24 frames, 8 MiB per JPEG, 64 MiB per request, and
16,777,216 pixels per image. Override with `POSE_MAX_FRAME_COUNT`,
`POSE_MAX_IMAGE_BYTES`, `POSE_MAX_REQUEST_BYTES`, and `POSE_MAX_IMAGE_PIXELS`.
Invalid input returns a structured JSON error. Inference is CPU-based and uses
IMAGE mode, matching the existing independently sampled video frames.

## Tests and real-video check

Run service validation tests:

```sh
cd services/pose-engine
../../services/pose-engine/.venv/bin/python -m unittest discover -s tests -v
```

Check authentication:

```sh
curl -i -X POST http://localhost:8001/analyze \
  -H 'Content-Type: application/json' \
  -d '{"frames":[]}'
```

This request should return `401` because it has no Bearer token. For a real
end-to-end check, submit an actual exercise video through the existing workout
upload form (maximum 60 MiB). Confirm the admin review entry contains a real
engine result and that uncertain/no-pose cases remain in human review. Do not
treat a health check or a successful HTTP response as proof of exercise
verification.

## Deployment notes

The existing Next.js video path requires a Node.js host with FFmpeg, writable
persistent storage, and the SQLite native module. The HTTP call can reach this
service over HTTPS from that host. A Cloudflare Worker can make outbound HTTPS
requests, but it cannot run this application's current `child_process`,
local-file, or `better-sqlite3` video path unchanged.

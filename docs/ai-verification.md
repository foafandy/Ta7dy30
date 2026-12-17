# AI Verification Engine

This deployment verifies meal photos and workout proof with a real pipeline: private
storage → authenticity checks → configured AI/pose engine → deterministic scoring →
human review where needed. It never invents a result when an engine is missing.

## Workflow

```
Uploaded → Processing → AI Analyzed → Needs User Confirmation → Needs Human Review → Verified / Rejected
```

- `ai_verification_jobs` holds one job per upload and enforces the transitions above.
- A task is only counted in the commitment score when its `daily_tasks.status` is `Approved`.
  A pose-based workout can be auto-approved only when the supported movement match and the
  confidence, repetition, and authenticity checks pass. An unavailable, unsupported, or
  uncertain analysis stays in human review; no AI result releases a refund or executes money.
- Food: the model estimates visible items. The plan-match score stored for decisions is
  recomputed server-side by the deterministic matcher (`src/lib/ai/match.ts`) from the
  stored grams/macros. `user_confirmation_required = 1` until the client confirms the items.
- Workout: video → frames (ffmpeg) → pose landmarks (MediaPipe or an HTTP pose service) →
  movement pattern + rep estimate + exercise match. Stills use the vision model.
  With no pose engine configured, videos go straight to `Needs Human Review`.
- Pose detection, movement classification, rep estimation, and the final decision are separate
  stages. There is no exercise-form assessment yet; `quality_score` is only an angle-amplitude
  heuristic and must not be interpreted as a form or safety score.
- Exercise matching is intentionally conservative: only the detected squat pattern maps to
  `squat`. Elbow flexion alone cannot distinguish curls from push-ups, rows, or triceps
  extensions, and knee flexion cannot distinguish lunges or other leg exercises, so those
  cases stay in human review instead of being treated as confirmed exercise matches.

## Tables

| table | purpose |
| --- | --- |
| `media_uploads` | one row per verified upload: checksum, perceptual hash, capture time, findings |
| `ai_verification_jobs` | workflow state per upload, engine/model, attempts, error |
| `food_analysis_results` | detected foods, quantities, macros, plan match, confidence, missing/additional |
| `workout_analysis_results` | engine, frames, pose detected, movement, reps, match, report JSON |
| `duplicate_detection_records` | checksum / perceptual-hash matches with distance and scope |
| `verification_reviews` | every admin decision (Approve / Reject / Request New Photo) |

## Environment

```
OPENAI_API_KEY=             # enables food + still-workout vision analysis
AI_BASE_URL=https://api.openai.com/v1
AI_VISION_MODEL=gpt-4o-mini
AI_PROVIDER=openai          # set to "none" to disable AI explicitly
```

With no key the engine writes an `unavailable` result explaining that analysis is not
configured, marks the food job `Needs User Confirmation` (the client enters items) and the
workout job `Needs Human Review`. No numbers are fabricated.

### Workout video analysis

```
POSE_ENGINE=http                    # auto | mediapipe | http | none
POSE_FRAME_COUNT=8
POSE_SERVICE_URL=http://localhost:8001/analyze
POSE_SERVICE_TOKEN=<same-secret-in-Next-and-FastAPI>
MEDIAPIPE_POSE_MODEL=/absolute/path/to/pose_landmarker_lite.task
FFMPEG_PATH=/path/to/ffmpeg           # optional when ffmpeg is on PATH
```

- The FastAPI MediaPipe service, model download, token configuration, request limits,
  and local run instructions are in `services/pose-engine/README.md`.
- `http` mode posts `{frames:[{t,image_base64,mime}]}` and expects
  `{frames:[{t,landmarks:[{x,y,z,visibility}]}]}`. This is the extension point for other
  computer-vision models (YOLO, custom action recognition, …).
- `mediapipe` mode is an optional in-process JavaScript adapter and requires
  `@mediapipe/tasks-vision` plus the `.task` model file. The Python service is the
  configured local development path.
- Frames are extracted to a temp directory and deleted after the analysis.

### Authenticity

- SHA-256 checksum + 64-bit perceptual (difference) hash stored for every image.
- Exact re-upload of the same bytes for the same task is blocked.
- Near-duplicates (hash distance ≤ `DUPLICATE_PHASH_THRESHOLD`) and metadata anomalies are
  recorded as findings and route the job to human review. Metadata and timestamps are treated
  as signals only, never as proof of authenticity.

### Limits

```
UPLOAD_BURST_LIMIT=10   # per user per 10 minutes
UPLOAD_DAILY_LIMIT=40   # per user per 24 hours
```

Rate-limit state is derived from `media_uploads`, so it survives restarts.

## Business rule

`src/lib/adherence.ts` computes the commitment score from `daily_tasks` rows whose status is
`Approved`. For pose-based videos, the current automatic exercise match is limited to the squat
pattern; unsupported movements go to human review. This movement/repetition check does not
validate form. Refund eligibility, refund review, and refund transactions use separate rules and
cannot be triggered by an AI score alone (`src/lib/payments.ts`).

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'admin')),
  locale        TEXT NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar', 'en')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id              TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name            TEXT NOT NULL,
  phone                TEXT,
  age                  INTEGER,
  gender               TEXT CHECK (gender IN ('male', 'female', 'other')),
  height_cm            REAL,
  current_weight_kg    REAL,
  target_weight_kg     REAL,
  fitness_goal         TEXT CHECK (fitness_goal IN ('fat_loss', 'muscle_gain', 'recomposition', 'general_fitness')),
  experience           TEXT CHECK (experience IN ('beginner', 'intermediate', 'advanced')),
  equipment            TEXT,
  training_days        TEXT,
  activity_level       TEXT CHECK (activity_level IN ('sedentary', 'light', 'moderate', 'high', 'very_high')),
  food_preferences     TEXT,
  allergies            TEXT,
  preferred_locale     TEXT NOT NULL DEFAULT 'ar',
  assessment_completed_at TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS body_assessments (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weight_kg      REAL NOT NULL,
  height_cm      REAL NOT NULL,
  bmi            REAL NOT NULL,
  body_fat_est   REAL,
  front_media_id TEXT,
  side_media_id  TEXT,
  back_media_id  TEXT,
  notes          TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assessments_user ON body_assessments(user_id);

-- ---------------------------------------------------------------------------
-- Programs & challenges (admin managed)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fitness_levels (
  id                    TEXT PRIMARY KEY,
  code                  TEXT NOT NULL UNIQUE CHECK (code IN ('L1', 'L2', 'L3')),
  name_en               TEXT NOT NULL,
  name_ar               TEXT NOT NULL,
  description_en        TEXT,
  description_ar        TEXT,
  weekly_training_days  INTEGER NOT NULL DEFAULT 3,
  sort_order            INTEGER NOT NULL DEFAULT 0,
  active                INTEGER NOT NULL DEFAULT 1,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS challenges (
  id                   TEXT PRIMARY KEY,
  level_id             TEXT NOT NULL REFERENCES fitness_levels(id),
  title_en             TEXT NOT NULL,
  title_ar             TEXT NOT NULL,
  summary_en           TEXT,
  summary_ar           TEXT,
  duration_days        INTEGER NOT NULL DEFAULT 30,
  price_cents          INTEGER NOT NULL DEFAULT 0,
  currency             TEXT NOT NULL DEFAULT 'USD',
  refund_threshold_pct REAL NOT NULL DEFAULT 80,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_programs (
  id          TEXT PRIMARY KEY,
  level_id    TEXT NOT NULL REFERENCES fitness_levels(id) ON DELETE CASCADE,
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_days (
  id           TEXT PRIMARY KEY,
  program_id   TEXT NOT NULL REFERENCES workout_programs(id) ON DELETE CASCADE,
  day_number   INTEGER NOT NULL,
  is_rest_day  INTEGER NOT NULL DEFAULT 0,
  title_en     TEXT NOT NULL,
  title_ar     TEXT NOT NULL,
  focus_en     TEXT,
  focus_ar     TEXT,
  UNIQUE (program_id, day_number)
);

CREATE TABLE IF NOT EXISTS exercises (
  id              TEXT PRIMARY KEY,
  workout_day_id  TEXT NOT NULL REFERENCES workout_days(id) ON DELETE CASCADE,
  name_en         TEXT NOT NULL,
  name_ar         TEXT NOT NULL,
  sets            INTEGER NOT NULL DEFAULT 3,
  reps            TEXT NOT NULL DEFAULT '10-12',
  rest_seconds    INTEGER NOT NULL DEFAULT 60,
  video_url       TEXT,
  instructions_en TEXT,
  instructions_ar TEXT,
  equipment       TEXT NOT NULL DEFAULT 'bodyweight',
  sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS nutrition_programs (
  id             TEXT PRIMARY KEY,
  level_id       TEXT NOT NULL REFERENCES fitness_levels(id) ON DELETE CASCADE,
  name_en        TEXT NOT NULL,
  name_ar        TEXT NOT NULL,
  base_calories  INTEGER NOT NULL DEFAULT 2000,
  base_protein_g INTEGER NOT NULL DEFAULT 150,
  base_carbs_g   INTEGER NOT NULL DEFAULT 200,
  base_fat_g     INTEGER NOT NULL DEFAULT 65,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nutrition_days (
  id          TEXT PRIMARY KEY,
  program_id  TEXT NOT NULL REFERENCES nutrition_programs(id) ON DELETE CASCADE,
  day_number  INTEGER NOT NULL,
  title_en    TEXT NOT NULL,
  title_ar    TEXT NOT NULL,
  UNIQUE (program_id, day_number)
);

CREATE TABLE IF NOT EXISTS meals (
  id               TEXT PRIMARY KEY,
  nutrition_day_id TEXT NOT NULL REFERENCES nutrition_days(id) ON DELETE CASCADE,
  slot             TEXT NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
  name_en          TEXT NOT NULL,
  name_ar          TEXT NOT NULL,
  sort_order       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS meal_items (
  id         TEXT PRIMARY KEY,
  meal_id    TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  name_en    TEXT NOT NULL,
  name_ar    TEXT NOT NULL,
  grams      REAL NOT NULL DEFAULT 100,
  unit       TEXT NOT NULL DEFAULT 'g',
  calories   REAL NOT NULL DEFAULT 0,
  protein_g  REAL NOT NULL DEFAULT 0,
  carbs_g    REAL NOT NULL DEFAULT 0,
  fat_g      REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------------
-- Enrollments & personalized plans
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS challenge_enrollments (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id      TEXT NOT NULL REFERENCES challenges(id),
  level_id          TEXT NOT NULL REFERENCES fitness_levels(id),
  status            TEXT NOT NULL DEFAULT 'awaiting_payment'
                    CHECK (status IN ('awaiting_payment', 'active', 'completed', 'cancelled')),
  duration_days     INTEGER NOT NULL DEFAULT 30,
  started_at        TEXT,
  ends_at           TEXT,
  initial_weight_kg REAL,
  target_calories   INTEGER,
  target_protein_g  INTEGER,
  target_carbs_g    INTEGER,
  target_fat_g      INTEGER,
  final_score       REAL,
  refund_state      TEXT NOT NULL DEFAULT 'not_eligible_yet'
                    CHECK (refund_state IN ('not_eligible_yet', 'eligible', 'pending_final_review',
                                            'approved', 'refund_processing', 'refunded', 'not_eligible')),
  closed_at         TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enroll_user ON challenge_enrollments(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enroll_one_live
  ON challenge_enrollments(user_id) WHERE status IN ('awaiting_payment', 'active');

CREATE TABLE IF NOT EXISTS plan_days (
  id               TEXT PRIMARY KEY,
  enrollment_id    TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  day_index        INTEGER NOT NULL,
  plan_date        TEXT NOT NULL,
  workout_day_id   TEXT REFERENCES workout_days(id) ON DELETE SET NULL,
  nutrition_day_id TEXT REFERENCES nutrition_days(id) ON DELETE SET NULL,
  is_rest_day      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (enrollment_id, day_index)
);

CREATE TABLE IF NOT EXISTS daily_tasks (
  id            TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  plan_day_id   TEXT NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  day_index     INTEGER NOT NULL,
  task_date     TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('workout', 'meal', 'habit')),
  habit_key     TEXT,
  slot          TEXT,
  ref_id        TEXT,
  title_en      TEXT NOT NULL,
  title_ar      TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'Pending'
                CHECK (status IN ('Pending', 'Submitted', 'Under Review', 'Approved', 'Rejected')),
  points_max    REAL NOT NULL DEFAULT 1,
  reviewed_by   TEXT,
  reviewed_at   TEXT,
  review_note   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (enrollment_id, day_index, kind, slot)
);
CREATE INDEX IF NOT EXISTS idx_tasks_day ON daily_tasks(enrollment_id, day_index);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON daily_tasks(status);

CREATE TABLE IF NOT EXISTS media_files (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('body_front', 'body_side', 'body_back',
                                              'meal', 'workout', 'progress')),
  storage_key   TEXT NOT NULL,
  original_name TEXT,
  mime          TEXT NOT NULL,
  bytes         INTEGER NOT NULL,
  checksum      TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_user ON media_files(user_id);

CREATE TABLE IF NOT EXISTS task_submissions (
  id           TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL REFERENCES daily_tasks(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt      INTEGER NOT NULL DEFAULT 1,
  status       TEXT NOT NULL DEFAULT 'Submitted'
               CHECK (status IN ('Submitted', 'Under Review', 'Approved', 'Rejected')),
  note         TEXT,
  declared     TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_at  TEXT,
  reviewed_by  TEXT,
  review_note  TEXT,
  UNIQUE (task_id, attempt)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_submission_one_approved
  ON task_submissions(task_id) WHERE status = 'Approved';

CREATE TABLE IF NOT EXISTS submission_media (
  submission_id TEXT NOT NULL REFERENCES task_submissions(id) ON DELETE CASCADE,
  media_id      TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'proof',
  PRIMARY KEY (submission_id, media_id)
);

CREATE TABLE IF NOT EXISTS food_analysis (
  id            TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL UNIQUE REFERENCES task_submissions(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'unavailable')),
  confidence    REAL,
  compliance_pct REAL,
  calories      REAL,
  protein_g     REAL,
  carbs_g       REAL,
  fat_g         REAL,
  planned_json  TEXT,
  actual_json   TEXT,
  detected_json TEXT,
  message       TEXT,
  raw_response  TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_analysis (
  id                 TEXT PRIMARY KEY,
  submission_id      TEXT NOT NULL UNIQUE REFERENCES task_submissions(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'unavailable')),
  expected_exercise  TEXT,
  detected_exercise  TEXT,
  match_score        REAL,
  pose_reps          INTEGER,
  quality_score      REAL,
  confidence         REAL,
  verdict            TEXT CHECK (verdict IN ('Verified', 'Needs Review', 'Rejected')),
  message            TEXT,
  raw_response       TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Scoring
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adherence_config (
  id                       INTEGER PRIMARY KEY CHECK (id = 1),
  workout_weight           REAL NOT NULL DEFAULT 40,
  nutrition_weight         REAL NOT NULL DEFAULT 40,
  tracking_weight          REAL NOT NULL DEFAULT 20,
  auto_approve_nutrition   REAL NOT NULL DEFAULT 85,
  min_confidence           REAL NOT NULL DEFAULT 60,
  weight_check_interval    INTEGER NOT NULL DEFAULT 7,
  updated_by               TEXT,
  updated_at               TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS adherence_records (
  id                 TEXT PRIMARY KEY,
  enrollment_id      TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  day_index          INTEGER NOT NULL,
  record_date        TEXT NOT NULL,
  workout_earned     REAL NOT NULL DEFAULT 0,
  workout_available  REAL NOT NULL DEFAULT 0,
  nutrition_earned   REAL NOT NULL DEFAULT 0,
  nutrition_available REAL NOT NULL DEFAULT 0,
  tracking_earned    REAL NOT NULL DEFAULT 0,
  tracking_available REAL NOT NULL DEFAULT 0,
  score              REAL NOT NULL DEFAULT 0,
  computed_at        TEXT NOT NULL,
  locked             INTEGER NOT NULL DEFAULT 0,
  UNIQUE (enrollment_id, day_index)
);

CREATE TABLE IF NOT EXISTS score_adjustments (
  id            TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  day_index     INTEGER,
  points_delta  REAL NOT NULL,
  reason        TEXT NOT NULL,
  admin_id      TEXT NOT NULL REFERENCES users(id),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS progress_records (
  id            TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recorded_on   TEXT NOT NULL,
  day_index     INTEGER NOT NULL,
  weight_kg     REAL,
  water_ml      INTEGER,
  activity_min  INTEGER,
  notes         TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (enrollment_id, recorded_on)
);

CREATE TABLE IF NOT EXISTS progress_photos (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrollment_id TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,
  media_id      TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  captured_on   TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Money
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrollment_id TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'choose',
  payment_proof_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
  provider_ref  TEXT,
  payment_url   TEXT,
  amount_cents  INTEGER NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'USD',
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  paid_at       TEXT,
  created_at    TEXT NOT NULL,
  recorded_by   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_ref
  ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS refund_requests (
  id                  TEXT PRIMARY KEY,
  enrollment_id       TEXT NOT NULL UNIQUE REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_cents        INTEGER NOT NULL,
  currency            TEXT NOT NULL DEFAULT 'USD',
  final_score         REAL NOT NULL,
  threshold_pct       REAL NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending_final_review'
                      CHECK (status IN ('pending_final_review', 'approved', 'rejected',
                                        'refund_processing', 'refunded')),
  requested_at        TEXT NOT NULL,
  decided_at          TEXT,
  decided_by          TEXT,
  decision_reason     TEXT
);

CREATE TABLE IF NOT EXISTS refund_transactions (
  id                TEXT PRIMARY KEY,
  refund_request_id TEXT NOT NULL REFERENCES refund_requests(id) ON DELETE CASCADE,
  provider          TEXT NOT NULL,
  provider_ref      TEXT,
  amount_cents      INTEGER NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'USD',
  status            TEXT NOT NULL DEFAULT 'recorded'
                    CHECK (status IN ('recorded', 'processing', 'completed', 'failed')),
  note              TEXT,
  executed_at       TEXT,
  recorded_by       TEXT,
  created_at        TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Engagement & governance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title_en   TEXT NOT NULL,
  title_ar   TEXT NOT NULL,
  body_en    TEXT,
  body_ar    TEXT,
  link       TEXT,
  read_at    TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe
  ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id         TEXT PRIMARY KEY,
  actor_id   TEXT,
  actor_role TEXT,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  meta       TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- AI verification engine
-- ---------------------------------------------------------------------------
-- Every verified upload keeps its own record so the provenance of a decision
-- (who uploaded, which task, which engine, which hashes) stays auditable even
-- after the submission is reviewed.
CREATE TABLE IF NOT EXISTS media_uploads (
  id                TEXT PRIMARY KEY,
  media_id          TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrollment_id     TEXT REFERENCES challenge_enrollments(id) ON DELETE SET NULL,
  task_id           TEXT REFERENCES daily_tasks(id) ON DELETE SET NULL,
  submission_id     TEXT REFERENCES task_submissions(id) ON DELETE SET NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('meal', 'workout', 'progress', 'body_front', 'body_side', 'body_back')),
  mime              TEXT NOT NULL,
  bytes             INTEGER NOT NULL,
  checksum          TEXT,
  perceptual_hash   TEXT,
  hash_bits         INTEGER,
  captured_at       TEXT,
  uploaded_at       TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'received',
  suspicious        INTEGER NOT NULL DEFAULT 0,
  findings_json     TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_uploads_user ON media_uploads(user_id, uploaded_at);
CREATE INDEX IF NOT EXISTS idx_media_uploads_task ON media_uploads(task_id);
CREATE INDEX IF NOT EXISTS idx_media_uploads_sub ON media_uploads(submission_id);
CREATE INDEX IF NOT EXISTS idx_media_uploads_phash ON media_uploads(perceptual_hash);

CREATE TABLE IF NOT EXISTS ai_verification_jobs (
  id              TEXT PRIMARY KEY,
  media_upload_id TEXT REFERENCES media_uploads(id) ON DELETE CASCADE,
  submission_id   TEXT REFERENCES task_submissions(id) ON DELETE CASCADE,
  task_id         TEXT NOT NULL REFERENCES daily_tasks(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrollment_id   TEXT NOT NULL REFERENCES challenge_enrollments(id) ON DELETE CASCADE,
  day_index       INTEGER NOT NULL,
  job_type        TEXT NOT NULL CHECK (job_type IN ('food', 'workout')),
  status          TEXT NOT NULL DEFAULT 'Uploaded'
                  CHECK (status IN ('Uploaded', 'Processing', 'AI Analyzed',
                                    'Needs User Confirmation', 'Needs Human Review',
                                    'Verified', 'Rejected')),
  engine          TEXT,
  engine_version  TEXT,
  model           TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  error           TEXT,
  started_at      TEXT,
  finished_at     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verify_jobs_status ON ai_verification_jobs(status);
CREATE INDEX IF NOT EXISTS idx_verify_jobs_sub ON ai_verification_jobs(submission_id);
CREATE INDEX IF NOT EXISTS idx_verify_jobs_user ON ai_verification_jobs(user_id);

CREATE TABLE IF NOT EXISTS food_analysis_results (
  id                          TEXT PRIMARY KEY,
  job_id                      TEXT NOT NULL UNIQUE REFERENCES ai_verification_jobs(id) ON DELETE CASCADE,
  submission_id               TEXT NOT NULL REFERENCES task_submissions(id) ON DELETE CASCADE,
  provider                    TEXT NOT NULL,
  model                       TEXT,
  status                      TEXT NOT NULL CHECK (status IN ('completed', 'unavailable', 'failed')),
  detected_foods_json         TEXT,
  estimated_quantities_json   TEXT,
  estimated_calories          REAL,
  estimated_protein           REAL,
  estimated_carbs             REAL,
  estimated_fats              REAL,
  plan_match_score            REAL,
  confidence_level            REAL,
  missing_items_json          TEXT,
  additional_items_json       TEXT,
  user_confirmation_required  INTEGER NOT NULL DEFAULT 1,
  verification_status         TEXT NOT NULL,
  unreadable                  INTEGER NOT NULL DEFAULT 0,
  notes                       TEXT,
  raw_response                TEXT,
  created_at                  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_analysis_results (
  id                  TEXT PRIMARY KEY,
  job_id              TEXT NOT NULL UNIQUE REFERENCES ai_verification_jobs(id) ON DELETE CASCADE,
  submission_id       TEXT NOT NULL REFERENCES task_submissions(id) ON DELETE CASCADE,
  engine              TEXT NOT NULL,
  engine_version      TEXT,
  status              TEXT NOT NULL CHECK (status IN ('completed', 'unavailable', 'failed')),
  expected_exercise   TEXT,
  detected_exercise   TEXT,
  movement_pattern    TEXT,
  match_score         REAL,
  reps_estimated      INTEGER,
  quality_score       REAL,
  confidence          REAL,
  frames_analyzed     INTEGER NOT NULL DEFAULT 0,
  pose_detected       INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL,
  report_json         TEXT,
  notes               TEXT,
  raw_response        TEXT,
  created_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS duplicate_detection_records (
  id                    TEXT PRIMARY KEY,
  media_upload_id       TEXT NOT NULL REFERENCES media_uploads(id) ON DELETE CASCADE,
  matched_media_id      TEXT,
  matched_media_upload  TEXT,
  method                TEXT NOT NULL CHECK (method IN ('checksum', 'perceptual_hash')),
  distance              INTEGER,
  threshold             INTEGER,
  scope                 TEXT NOT NULL CHECK (scope IN ('same_task', 'same_user', 'global')),
  is_duplicate          INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_duplicate_upload ON duplicate_detection_records(media_upload_id);

CREATE TABLE IF NOT EXISTS verification_reviews (
  id              TEXT PRIMARY KEY,
  job_id          TEXT REFERENCES ai_verification_jobs(id) ON DELETE SET NULL,
  submission_id   TEXT NOT NULL REFERENCES task_submissions(id) ON DELETE CASCADE,
  reviewer_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  decision        TEXT NOT NULL CHECK (decision IN ('Approved', 'Rejected', 'Request New Photo')),
  previous_status TEXT,
  new_status      TEXT,
  note            TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verification_reviews_sub ON verification_reviews(submission_id);

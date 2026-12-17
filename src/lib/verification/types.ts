import "server-only";

export const VERIFICATION_STATUSES = [
  "Uploaded",
  "Processing",
  "AI Analyzed",
  "Needs User Confirmation",
  "Needs Human Review",
  "Verified",
  "Rejected",
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type VerificationJobType = "food" | "workout";

export type VerificationJob = {
  id: string;
  media_upload_id: string | null;
  submission_id: string | null;
  task_id: string;
  user_id: string;
  enrollment_id: string;
  day_index: number;
  job_type: VerificationJobType;
  status: VerificationStatus;
  engine: string | null;
  engine_version: string | null;
  model: string | null;
  attempts: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MediaUpload = {
  id: string;
  media_id: string;
  user_id: string;
  enrollment_id: string | null;
  task_id: string | null;
  submission_id: string | null;
  kind: string;
  mime: string;
  bytes: number;
  checksum: string | null;
  perceptual_hash: string | null;
  hash_bits: number | null;
  captured_at: string | null;
  uploaded_at: string;
  status: string;
  suspicious: number;
  findings_json: string | null;
  created_at: string;
};

export type FoodAnalysisResult = {
  id: string;
  job_id: string;
  submission_id: string;
  provider: string;
  model: string | null;
  status: "completed" | "unavailable" | "failed";
  detected_foods_json: string | null;
  estimated_quantities_json: string | null;
  estimated_calories: number | null;
  estimated_protein: number | null;
  estimated_carbs: number | null;
  estimated_fats: number | null;
  plan_match_score: number | null;
  confidence_level: number | null;
  missing_items_json: string | null;
  additional_items_json: string | null;
  user_confirmation_required: number;
  verification_status: VerificationStatus;
  unreadable: number;
  notes: string | null;
  raw_response: string | null;
  created_at: string;
};

export type WorkoutAnalysisResult = {
  id: string;
  job_id: string;
  submission_id: string;
  engine: string;
  engine_version: string | null;
  status: "completed" | "unavailable" | "failed";
  expected_exercise: string | null;
  detected_exercise: string | null;
  movement_pattern: string | null;
  match_score: number | null;
  reps_estimated: number | null;
  quality_score: number | null;
  confidence: number | null;
  frames_analyzed: number;
  pose_detected: number;
  verification_status: VerificationStatus;
  report_json: string | null;
  notes: string | null;
  raw_response: string | null;
  created_at: string;
};

export type VerificationBundle = {
  job: VerificationJob | null;
  upload: MediaUpload | null;
  food: FoodAnalysisResult | null;
  workout: WorkoutAnalysisResult | null;
  duplicates: Array<{
    id: string;
    matched_media_id: string | null;
    matched_media_upload: string | null;
    method: "checksum" | "perceptual_hash";
    distance: number | null;
    threshold: number | null;
    scope: "same_task" | "same_user" | "global";
    is_duplicate: number;
    created_at: string;
  }>;
  reviews: Array<{
    id: string;
    decision: "Approved" | "Rejected" | "Request New Photo";
    previous_status: string | null;
    new_status: string | null;
    note: string | null;
    created_at: string;
    reviewer_email: string | null;
  }>;
};

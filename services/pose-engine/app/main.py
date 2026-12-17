from __future__ import annotations

import base64
import binascii
import hmac
import logging
import math
import os
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import List, Literal, Optional

import cv2
import mediapipe as mp
import numpy as np
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger("pose-engine")
SERVICE_DIR = Path(__file__).resolve().parents[1]


def positive_int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise RuntimeError("{} must be a positive integer".format(name)) from exc
    if value <= 0:
        raise RuntimeError("{} must be a positive integer".format(name))
    return value


MAX_FRAME_COUNT = positive_int_env("POSE_MAX_FRAME_COUNT", 24)
MAX_IMAGE_BYTES = positive_int_env("POSE_MAX_IMAGE_BYTES", 8 * 1024 * 1024)
MAX_REQUEST_BYTES = positive_int_env("POSE_MAX_REQUEST_BYTES", 64 * 1024 * 1024)
MAX_IMAGE_PIXELS = positive_int_env("POSE_MAX_IMAGE_PIXELS", 16_777_216)
MAX_BASE64_CHARS = 4 * ((MAX_IMAGE_BYTES + 2) // 3)


class FrameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    t: float = Field(ge=0, allow_inf_nan=False, strict=True)
    image_base64: str = Field(min_length=1, max_length=MAX_BASE64_CHARS)
    mime: Literal["image/jpeg"]


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    frames: List[FrameRequest]

    @field_validator("frames")
    @classmethod
    def validate_frame_count(cls, frames: List[FrameRequest]) -> List[FrameRequest]:
        if not 1 <= len(frames) <= MAX_FRAME_COUNT:
            raise ValueError(
                "frames must contain between 1 and {} entries".format(MAX_FRAME_COUNT)
            )
        return frames


class LandmarkResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float
    y: float
    z: float
    visibility: float


class FrameResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    t: float
    landmarks: List[LandmarkResponse]


class AnalyzeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    frames: List[FrameResponse]


class RequestSizeLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = {key.lower(): value for key, value in scope.get("headers", [])}
        content_length = headers.get(b"content-length")
        if content_length:
            try:
                if int(content_length) > self.max_bytes:
                    await self._reject(send)
                    return
            except ValueError:
                await self._reject(send, status_code=400, code="invalid_content_length")
                return

        chunks = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            if message["type"] != "http.request":
                continue
            chunks.extend(message.get("body", b""))
            if len(chunks) > self.max_bytes:
                await self._reject(send)
                return
            if not message.get("more_body", False):
                break

        body = bytes(chunks)
        replayed = False

        async def replay_receive():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return {"type": "http.disconnect"}

        await self.app(scope, replay_receive, send)

    @staticmethod
    async def _reject(
        send: Send,
        status_code: int = 413,
        code: str = "request_too_large",
    ) -> None:
        response = JSONResponse(
            status_code=status_code,
            content={"error": {"code": code, "message": "Request rejected"}},
        )
        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": response.raw_headers,
            }
        )
        await send({"type": "http.response.body", "body": response.body})


def model_path_from_env() -> Path:
    raw = os.getenv("MEDIAPIPE_POSE_MODEL", "").strip()
    model_path = Path(raw).expanduser() if raw else SERVICE_DIR / "models" / "pose_landmarker_lite.task"
    if not model_path.is_absolute():
        model_path = SERVICE_DIR / model_path
    return model_path.resolve()


def decode_jpeg(image_base64: str, mime: str) -> np.ndarray:
    if mime != "image/jpeg":
        raise HTTPException(
            status_code=415,
            detail={"code": "unsupported_image_type", "message": "Only image/jpeg is supported"},
        )
    try:
        image_bytes = base64.b64decode(image_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "invalid_base64", "message": "Image data is not valid Base64"},
        ) from exc
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail={"code": "image_size_invalid", "message": "Image is empty or too large"},
        )
    if not image_bytes.startswith(b"\xff\xd8\xff"):
        raise HTTPException(
            status_code=400,
            detail={"code": "invalid_jpeg", "message": "Image bytes are not a JPEG"},
        )

    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None or image.size == 0:
        raise HTTPException(
            status_code=400,
            detail={"code": "invalid_jpeg", "message": "JPEG image could not be decoded"},
        )
    height, width = image.shape[:2]
    if height <= 0 or width <= 0 or height * width > MAX_IMAGE_PIXELS:
        raise HTTPException(
            status_code=413,
            detail={"code": "image_dimensions_invalid", "message": "Image dimensions exceed the limit"},
        )
    return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)


def authorize_bearer(authorization: Optional[str], expected_token: str) -> None:
    if not authorization:
        raise HTTPException(
            status_code=401,
            detail={"code": "unauthorized", "message": "Bearer token is required"},
            headers={"WWW-Authenticate": "Bearer"},
        )
    scheme, separator, supplied_token = authorization.partition(" ")
    if (
        not separator
        or scheme.lower() != "bearer"
        or not hmac.compare_digest(supplied_token, expected_token)
    ):
        raise HTTPException(
            status_code=401,
            detail={"code": "unauthorized", "message": "Bearer token is invalid"},
            headers={"WWW-Authenticate": "Bearer"},
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    token = os.getenv("POSE_SERVICE_TOKEN", "").strip()
    if len(token) < 32:
        raise RuntimeError("POSE_SERVICE_TOKEN must contain at least 32 characters")

    model_path = model_path_from_env()
    if not model_path.is_file():
        raise RuntimeError(
            "MediaPipe Pose Landmarker model not found at {}. Download the official "
            "pose_landmarker_lite.task model or set MEDIAPIPE_POSE_MODEL.".format(model_path)
        )
    if model_path.stat().st_size < 1024 * 1024:
        raise RuntimeError(
            "MediaPipe Pose Landmarker model at {} is unexpectedly small or invalid.".format(
                model_path
            )
        )

    try:
        options = vision.PoseLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=1,
        )
        landmarker = vision.PoseLandmarker.create_from_options(options)
    except Exception as exc:
        raise RuntimeError(
            "Could not load MediaPipe Pose Landmarker model at {}: {}".format(model_path, exc)
        ) from exc

    app.state.pose_token = token
    app.state.landmarker = landmarker
    app.state.inference_lock = Lock()
    logger.info("Pose Landmarker loaded successfully from %s", model_path)
    try:
        yield
    finally:
        landmarker.close()


app = FastAPI(title="Ta7dy30 Pose Engine", version="1.0.0", lifespan=lifespan)
app.add_middleware(RequestSizeLimitMiddleware, max_bytes=MAX_REQUEST_BYTES)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail and "message" in detail:
        error = detail
    else:
        error = {"code": "http_error", "message": str(detail)}
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": error},
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    details = [
        {"location": [str(part) for part in error["loc"]], "message": error["msg"]}
        for error in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "invalid_request",
                "message": "Request validation failed",
                "details": details,
            }
        },
    )


@app.exception_handler(Exception)
async def internal_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled pose-service error", exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={"error": {"code": "internal_error", "message": "Pose inference failed"}},
    )


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "engine": "mediapipe-pose-landmarker"}


@app.post("/analyze", response_model=AnalyzeResponse)
def analyze(
    payload: AnalyzeRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
) -> AnalyzeResponse:
    authorize_bearer(authorization, request.app.state.pose_token)
    landmarker = request.app.state.landmarker
    lock = request.app.state.inference_lock
    output: List[FrameResponse] = []

    for frame in payload.frames:
        rgb = decode_jpeg(frame.image_base64, frame.mime)
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        try:
            with lock:
                result = landmarker.detect(image)
        except Exception as exc:
            logger.exception("MediaPipe inference failed at frame timestamp %s", frame.t)
            raise HTTPException(
                status_code=500,
                detail={"code": "inference_failed", "message": "MediaPipe inference failed"},
            ) from exc

        detected_poses = result.pose_landmarks or []
        if not detected_poses:
            output.append(FrameResponse(t=frame.t, landmarks=[]))
            continue

        landmarks = detected_poses[0]
        if len(landmarks) != 33:
            logger.error("MediaPipe returned %s landmarks instead of 33", len(landmarks))
            raise HTTPException(
                status_code=502,
                detail={"code": "invalid_model_output", "message": "Expected 33 pose landmarks"},
            )

        response_landmarks: List[LandmarkResponse] = []
        for landmark in landmarks:
            values = (
                float(landmark.x),
                float(landmark.y),
                float(landmark.z),
                float(landmark.visibility),
            )
            if not all(math.isfinite(value) for value in values):
                raise HTTPException(
                    status_code=502,
                    detail={
                        "code": "invalid_model_output",
                        "message": "MediaPipe returned a non-finite landmark",
                    },
                )
            response_landmarks.append(
                LandmarkResponse(
                    x=values[0],
                    y=values[1],
                    z=values[2],
                    visibility=values[3],
                )
            )
        output.append(FrameResponse(t=frame.t, landmarks=response_landmarks))

    return AnalyzeResponse(frames=output)

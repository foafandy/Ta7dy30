import base64
import unittest

import cv2
import numpy as np
from fastapi import HTTPException

from app.main import AnalyzeRequest, authorize_bearer, decode_jpeg


def encoded_jpeg():
    success, encoded = cv2.imencode(".jpg", np.zeros((16, 16, 3), dtype=np.uint8))
    if not success:
        raise RuntimeError("Could not encode test JPEG")
    return base64.b64encode(encoded.tobytes()).decode("ascii")


class PoseServiceValidationTests(unittest.TestCase):
    def test_decodes_a_valid_jpeg_to_rgb(self):
        rgb = decode_jpeg(encoded_jpeg(), "image/jpeg")
        self.assertEqual(rgb.shape, (16, 16, 3))

    def test_rejects_non_jpeg_content(self):
        with self.assertRaises(HTTPException) as raised:
            decode_jpeg(base64.b64encode(b"not a jpeg").decode("ascii"), "image/jpeg")
        self.assertEqual(raised.exception.status_code, 400)

    def test_rejects_unsupported_mime(self):
        with self.assertRaises(HTTPException) as raised:
            decode_jpeg(encoded_jpeg(), "image/png")
        self.assertEqual(raised.exception.status_code, 415)

    def test_requires_a_bearer_token(self):
        with self.assertRaises(HTTPException) as raised:
            authorize_bearer(None, "x" * 32)
        self.assertEqual(raised.exception.status_code, 401)

    def test_rejects_an_invalid_bearer_token(self):
        with self.assertRaises(HTTPException) as raised:
            authorize_bearer("Bearer wrong-token", "x" * 32)
        self.assertEqual(raised.exception.status_code, 401)

    def test_accepts_the_existing_frame_contract(self):
        request = AnalyzeRequest(
            frames=[
                {
                    "t": 2,
                    "image_base64": encoded_jpeg(),
                    "mime": "image/jpeg",
                }
            ]
        )
        self.assertEqual(request.frames[0].t, 2)

    def test_rejects_too_many_frames(self):
        frames = [
            {"t": i, "image_base64": encoded_jpeg(), "mime": "image/jpeg"}
            for i in range(25)
        ]
        with self.assertRaises(ValueError):
            AnalyzeRequest(frames=frames)


if __name__ == "__main__":
    unittest.main()

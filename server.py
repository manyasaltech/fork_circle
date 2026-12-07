#!/usr/bin/env python3
"""
Fork Circle local development server & /api/collaborate POST handler.
Implements:
- Static file serving with SPA fallback for all 6 App Router routes
- POST /api/collaborate with strict server-side validation:
  * Field character lengths
  * Email regex validation
  * Collaboration type enum validation
  * HTTP 400 structured fieldErrors on invalid input
  * HTTP 200 with unique Reference ID (FLX-TIMESTAMP-RANDOM) on success
"""

import http.server
import json
import os
import random
import re
import socketserver
import string
import sys
import time
from urllib.parse import urlparse

PORT = int(os.environ.get("PORT", "4173"))
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))

VALID_COLLABORATION_TYPES = {
    "Hackathon Support",
    "Monetary Sponsorship",
    "In-kind Sponsorship",
    "Speakers & Mentors",
    "Promotional Partnerships",
    "College & Community Partnerships",
}

VALID_PARTNER_CATEGORIES = {
    "Hackathon Organizers",
    "Colleges & Universities",
    "Tech Companies",
    "Startup Founders",
    "Student Communities",
    "Developer Platforms",
    "Potential Sponsors",
}

SPA_ROUTES = {
    "/",
    "/about",
    "/collaborate",
    "/collaboration-details",
    "/communities",
    "/connect",
}

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")


def generate_reference_id() -> str:
    ts = int(time.time() * 1000)
    rand = "".join(random.choices(string.ascii_uppercase + string.digits, k=5))
    return f"FLX-{ts}-{rand}"


def validate_submission(payload: dict) -> dict:
    errors = {}

    name = str(payload.get("name", "")).strip()
    if len(name) < 2 or len(name) > 80:
        errors["name"] = "Name must be between 2 and 80 characters."

    email = str(payload.get("email", "")).strip()
    if not email or len(email) > 120 or not EMAIL_REGEX.match(email):
        errors["email"] = "Provide a valid email address (max 120 chars)."

    organization = str(payload.get("organization", "")).strip()
    if len(organization) < 2 or len(organization) > 120:
        errors["organization"] = "Organization / college name must be 2–120 characters."

    partner_category = str(payload.get("partnerCategory", "")).strip()
    if partner_category not in VALID_PARTNER_CATEGORIES:
        errors["partnerCategory"] = "Select a valid eligible partner category."

    collab_type = str(payload.get("collaborationType", "")).strip()
    if collab_type not in VALID_COLLABORATION_TYPES:
        errors["collaborationType"] = "Select a valid collaboration track."

    timeline = str(payload.get("timeline", "")).strip()
    if len(timeline) < 3 or len(timeline) > 80:
        errors["timeline"] = "Provide an estimated timeline or event window (3–80 chars)."

    message = str(payload.get("message", "")).strip()
    if len(message) < 20 or len(message) > 1500:
        errors["message"] = "Proposal summary must be between 20 and 1500 characters."

    if payload.get("consent") is not True:
        errors["consent"] = "Please confirm operational review consent to proceed."

    return errors


class ForkCircleHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, status_code: int, body: dict):
        encoded = json.dumps(body).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        parsed = urlparse(self.path)
        clean_path = parsed.path.rstrip("/") or "/"

        if clean_path in SPA_ROUTES:
            self.path = "/index.html"
            return super().do_GET()

        file_path = os.path.join(ROOT_DIR, clean_path.lstrip("/"))
        if os.path.isfile(file_path):
            return super().do_GET()

        # SPA fallback
        self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/collaborate":
            return self._send_json(404, {"error": "Endpoint not found."})

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send_json(400, {"error": "Invalid Content-Length header."})

        if content_length <= 0 or content_length > 65536:
            return self._send_json(400, {"error": "Request body is missing or too large."})

        raw_body = self.rfile.read(content_length)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self._send_json(400, {"error": "Malformed JSON payload."})

        if not isinstance(payload, dict):
            return self._send_json(400, {"error": "Expected a JSON object."})

        field_errors = validate_submission(payload)
        if field_errors:
            return self._send_json(
                400,
                {
                    "success": False,
                    "error": "Validation failed. Please review highlighted fields.",
                    "fieldErrors": field_errors,
                },
            )

        reference_id = generate_reference_id()
        return self._send_json(
            200,
            {
                "success": True,
                "referenceId": reference_id,
                "submittedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "message": "Collaboration proposal logged in Fork Circle dispatch.",
                "summary": {
                    "name": payload["name"].strip(),
                    "email": payload["email"].strip(),
                    "organization": payload["organization"].strip(),
                    "partnerCategory": payload["partnerCategory"].strip(),
                    "collaborationType": payload["collaborationType"].strip(),
                    "timeline": payload["timeline"].strip(),
                },
            },
        )


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    with ThreadingHTTPServer(("127.0.0.1", port), ForkCircleHandler) as httpd:
        print(f"Fork Circle running at http://127.0.0.1:{port}", flush=True)
        httpd.serve_forever()

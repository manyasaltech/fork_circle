const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const PORT = Number(process.env.PORT || 4173);
const ROOT_DIR = __dirname;

const VALID_COLLABORATION_TYPES = new Set([
  "Hackathon Support",
  "Monetary Sponsorship",
  "In-kind Sponsorship",
  "Speakers & Mentors",
  "Promotional Partnerships",
  "College & Community Partnerships",
]);

const VALID_PARTNER_CATEGORIES = new Set([
  "Hackathon Organizers",
  "Colleges & Universities",
  "Tech Companies",
  "Startup Founders",
  "Student Communities",
  "Developer Platforms",
  "Potential Sponsors",
]);

const SPA_ROUTES = new Set([
  "/",
  "/about",
  "/collaborate",
  "/collaboration-details",
  "/communities",
  "/connect",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function generateReferenceId() {
  const ts = Date.now();
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let rand = "";
  for (let i = 0; i < 5; i += 1) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `FLX-${ts}-${rand}`;
}

function validateSubmission(payload) {
  const errors = {};
  const str = (val) => (typeof val === "string" ? val.trim() : "");

  const name = str(payload.name);
  if (name.length < 2 || name.length > 80) {
    errors.name = "Name must be between 2 and 80 characters.";
  }

  const email = str(payload.email);
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    errors.email = "Provide a valid email address (max 120 chars).";
  }

  const organization = str(payload.organization);
  if (organization.length < 2 || organization.length > 120) {
    errors.organization = "Organization / college name must be 2–120 characters.";
  }

  const partnerCategory = str(payload.partnerCategory);
  if (!VALID_PARTNER_CATEGORIES.has(partnerCategory)) {
    errors.partnerCategory = "Select a valid eligible partner category.";
  }

  const collaborationType = str(payload.collaborationType);
  if (!VALID_COLLABORATION_TYPES.has(collaborationType)) {
    errors.collaborationType = "Select a valid collaboration track.";
  }

  const timeline = str(payload.timeline);
  if (timeline.length < 3 || timeline.length > 80) {
    errors.timeline = "Provide an estimated timeline or event window (3–80 chars).";
  }

  const message = str(payload.message);
  if (message.length < 20 || message.length > 1500) {
    errors.message = "Proposal summary must be between 20 and 1500 characters.";
  }

  if (payload.consent !== true) {
    errors.consent = "Please confirm operational review consent to proceed.";
  }

  return errors;
}

function sendJson(res, statusCode, body) {
  const data = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
  });
  res.end(data);
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url || "/");
  const cleanPath = (parsed.pathname || "/").replace(/\/+$/, "") || "/";

  if (req.method === "POST" && cleanPath === "/api/collaborate") {
    let raw = "";
    let tooLarge = false;
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        tooLarge = true;
        req.destroy();
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        sendJson(res, 400, { error: "Payload too large." });
        return;
      }
      let payload;
      try {
        payload = JSON.parse(raw || "{}");
      } catch (_e) {
        sendJson(res, 400, { error: "Malformed JSON payload." });
        return;
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        sendJson(res, 400, { error: "Expected a JSON object." });
        return;
      }

      const fieldErrors = validateSubmission(payload);
      if (Object.keys(fieldErrors).length > 0) {
        sendJson(res, 400, {
          success: false,
          error: "Validation failed. Please review highlighted fields.",
          fieldErrors,
        });
        return;
      }

      sendJson(res, 200, {
        success: true,
        referenceId: generateReferenceId(),
        submittedAt: new Date().toISOString(),
        message: "Collaboration proposal logged in Fork Circle dispatch.",
        summary: {
          name: payload.name.trim(),
          email: payload.email.trim(),
          organization: payload.organization.trim(),
          partnerCategory: payload.partnerCategory.trim(),
          collaborationType: payload.collaborationType.trim(),
          timeline: payload.timeline.trim(),
        },
      });
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Method not allowed." });
    return;
  }

  if (SPA_ROUTES.has(cleanPath)) {
    serveFile(res, path.join(ROOT_DIR, "index.html"));
    return;
  }

  const candidate = path.normalize(path.join(ROOT_DIR, cleanPath.replace(/^\/+/, "")));
  if (!candidate.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(candidate, (err, stats) => {
    if (!err && stats.isFile()) {
      serveFile(res, candidate);
    } else {
      serveFile(res, path.join(ROOT_DIR, "index.html"));
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Fork Circle running at http://127.0.0.1:${PORT}`);
});

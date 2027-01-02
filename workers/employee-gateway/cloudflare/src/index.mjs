const ALLOWED_ORIGIN = "https://khushfa-textile.web.app";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const json = (status, body, origin = "") => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...(origin === ALLOWED_ORIGIN ? {
      "access-control-allow-origin": ALLOWED_ORIGIN,
      "vary": "Origin"
    } : {})
  }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (url.pathname === "/v1/turnstile/verify") {
      if (origin !== ALLOWED_ORIGIN) {
        return json(403, { error: "origin_not_allowed" });
      }

      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": ALLOWED_ORIGIN,
            "access-control-allow-methods": "POST, OPTIONS",
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "600",
            "vary": "Origin"
          }
        });
      }

      if (request.method !== "POST") {
        return json(405, { error: "method_not_allowed" }, origin);
      }

      if (!env || typeof env.TURNSTILE_SECRET_KEY !== "string" || !env.TURNSTILE_SECRET_KEY) {
        return json(503, { error: "verification_not_configured" }, origin);
      }

      if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        return json(415, { error: "unsupported_content_type" }, origin);
      }

      let payload;
      try {
        const raw = await request.text();
        if (raw.length > 4096) return json(413, { error: "request_too_large" }, origin);
        payload = JSON.parse(raw);
      } catch {
        return json(400, { error: "invalid_request" }, origin);
      }

      const token = payload && typeof payload.token === "string" ? payload.token.trim() : "";
      if (!token || token.length > 2048) {
        return json(400, { error: "invalid_challenge_token" }, origin);
      }

      const form = new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token
      });
      const remoteIp = request.headers.get("CF-Connecting-IP");
      if (remoteIp) form.set("remoteip", remoteIp);

      let verification;
      try {
        const response = await fetch(TURNSTILE_VERIFY_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: form.toString()
        });
        if (!response.ok) return json(502, { error: "verification_unavailable" }, origin);
        verification = await response.json();
      } catch {
        return json(502, { error: "verification_unavailable" }, origin);
      }

      if (!verification || verification.success !== true || verification.hostname !== "khushfa-textile.web.app") {
        return json(403, { error: "turnstile_verification_failed" }, origin);
      }

      return json(200, { success: true }, origin);
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return json(200, {
        service: "khushfa-turnstile-verification",
        status: "verification-endpoint",
        ready: Boolean(env && env.TURNSTILE_SECRET_KEY)
      });
    }

    if (request.method === "POST" && /^\\/v1\\/stores\\/[^/]+\\/sales$/.test(url.pathname)) {
      return json(503, { error: "employee_sale_service_not_configured" });
    }

    return json(404, { error: "not_found" });
  }
};

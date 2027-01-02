const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  }
});

/**
 * Non-privileged bootstrap only.
 *
 * This Worker deliberately has no Google/Firebase binding, no secrets, and no
 * sale route. It exists only to establish a Cloudflare Worker identity after
 * an explicitly approved first deployment. Never treat this endpoint as the
 * employee sale service.
 */
export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json(200, {
        service: "khushfa-employee-sale-bootstrap",
        status: "bootstrap-only",
        ready: false
      });
    }

    if (request.method === "POST" && /^\/v1\/stores\/[^/]+\/sales$/.test(url.pathname)) {
      return json(503, {
        error: "employee_sale_service_not_configured"
      });
    }

    return json(404, { error: "not_found" });
  }
};

import { createServer } from "node:http";
import { createEmployeeGatewayHandler } from "./http-handler.mjs";

const port = Number(process.env.PORT || 8080);
const handler = createEmployeeGatewayHandler({});

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(payload)
  });
  res.end(payload);
}

const server = createServer(async (incoming, outgoing) => {
  if (incoming.url === "/healthz" && incoming.method === "GET") {
    return send(outgoing, 200, { ok: true });
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size > 65536) return send(outgoing, 413, { ok: false, error: "request_too_large" });
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (Array.isArray(value)) headers.set(name, value.join(", "));
      else if (value !== undefined) headers.set(name, value);
    }
    const method = incoming.method || "GET";
    const request = new Request("http://" + (incoming.headers.host || "localhost") + (incoming.url || "/"), {
      method,
      headers,
      ...(method === "GET" || method === "HEAD" || method === "OPTIONS" || body.length === 0 ? {} : { body })
    });
    const response = await handler(request, process.env);
    const responseBody = Buffer.from(await response.arrayBuffer());
    outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    outgoing.end(responseBody);
  } catch {
    if (!outgoing.headersSent) send(outgoing, 500, { ok: false, error: "internal_error" });
    else outgoing.destroy();
  }
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write("Employee gateway listening on port " + port + "\n");
});

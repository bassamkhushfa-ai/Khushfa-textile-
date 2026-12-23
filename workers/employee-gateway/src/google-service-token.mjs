function fail(code, status = 503) {
  throw Object.assign(new Error(code), { code, status });
}
function base64urlBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64urlText(value) {
  return base64urlBytes(new TextEncoder().encode(value));
}
function pemToArrayBuffer(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  if (!body) fail("service_auth_not_configured", 503);
  let binary;
  try { binary = atob(body); } catch { fail("service_auth_key_invalid", 503); }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function createGoogleServiceAccessToken(env, fetchImpl = fetch, now = Date.now()) {
  if (env.FIRESTORE_EMULATOR_HOST) return "owner";
  const email = String(env.FIREBASE_CLIENT_EMAIL || "");
  const privateKey = String(env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  if (!email || !privateKey) fail("service_auth_not_configured", 503);
  const issuedAt = Math.floor(now / 1000);
  const header = base64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64urlText(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: issuedAt,
    exp: issuedAt + 3600
  }));
  const unsigned = header + "." + claim;
  let key;
  try {
    key = await crypto.subtle.importKey(
      "pkcs8", pemToArrayBuffer(privateKey),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
    );
  } catch {
    fail("service_auth_key_invalid", 503);
  }
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64urlBytes(new Uint8Array(signature));
  let response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      }),
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    fail("service_auth_unavailable", 503);
  }
  if (!response.ok) fail("service_auth_failed", 503);
  const result = await response.json().catch(() => ({}));
  if (!result.access_token) fail("service_auth_failed", 503);
  return result.access_token;
}

function fail(code, status = 503) {
  throw Object.assign(new Error(code), { code, status });
}

/**
 * Cloud Run supplies short-lived credentials for its attached runtime service
 * account through the metadata server. No downloaded service-account key is
 * needed or accepted by this adapter.
 */
export async function createGoogleServiceAccessToken(env, fetchImpl = fetch) {
  if (env.FIRESTORE_EMULATOR_HOST) return "owner";
  let response;
  try {
    response = await fetchImpl(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      {
        method: "GET",
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(5000)
      }
    );
  } catch {
    fail("service_auth_unavailable", 503);
  }
  if (!response.ok) fail("service_auth_failed", 503);
  const result = await response.json().catch(() => ({}));
  if (typeof result.access_token !== "string" || !result.access_token) {
    fail("service_auth_failed", 503);
  }
  return result.access_token;
}

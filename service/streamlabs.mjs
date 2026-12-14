import { createOAuthHelper } from "./oauth-helper.mjs";

export const handleStreamlabs = createOAuthHelper({
  provider: "streamlabs",
  tokenUrl: "https://streamlabs.com/api/v2.0/token",
  defaultRedirectUri: "http://127.0.0.1:45565/callback",
  envPrefix: "STREAMLABS",
  rateLimitBinding: "STREAMLABS_EDGE_LIMIT",
  requireCodeVerifier: false,
  strictResponse: false,
});

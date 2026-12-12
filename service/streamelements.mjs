import { createOAuthHelper } from "./oauth-helper.mjs";

export const handleStreamElements = createOAuthHelper({
  provider: "streamelements",
  tokenUrl: "https://api.streamelements.com/oauth2/token",
  defaultRedirectUri: "http://127.0.0.1:45566/callback",
  envPrefix: "STREAMELEMENTS",
  rateLimitBinding: "STREAMELEMENTS_EDGE_LIMIT",
  requireCodeVerifier: false,
  strictResponse: false,
});

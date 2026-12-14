import { createOAuthHelper } from "./oauth-helper.mjs";

export const handleKick = createOAuthHelper({
  provider: "kick",
  tokenUrl: "https://id.kick.com/oauth/token",
  defaultRedirectUri: "http://127.0.0.1:45563/callback",
  envPrefix: "KICK",
  rateLimitBinding: "KICK_EDGE_LIMIT",
  requireCodeVerifier: true,
  strictResponse: true,
});

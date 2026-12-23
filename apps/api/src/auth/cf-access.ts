import { createRemoteJWKSet, jwtVerify } from "jose";

export type AccessVerifier = (token: string) => Promise<boolean>;

/** Cloudflare Access が付与する Cf-Access-Jwt-Assertion を検証する関数を作る */
export function createAccessVerifier(teamDomain: string, audience: string): AccessVerifier {
  const issuer = `https://${teamDomain}`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  return async (token) => {
    try {
      await jwtVerify(token, jwks, { issuer, audience });
      return true;
    } catch {
      return false;
    }
  };
}

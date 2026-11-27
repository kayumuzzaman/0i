/**
 * Exercise 40.1 Starter: OAuth Scoped Token Exchange & Validation
 */

export class OAuthTokenExchange {
  registerClient(
    _clientId: string,
    _clientSecret: string,
    _allowedScopes: string[],
  ): void {
    // TODO: Register client
  }

  exchangeToken(
    _clientId: string,
    _clientSecret: string,
    _requestedScope: string,
    _ttlSeconds = 3600,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): { accessToken: string; expiresIn: number; scope: string } {
    // TODO: Exchange credentials for scoped token
    return { accessToken: "", expiresIn: 0, scope: "" };
  }

  validateToken(
    _token: string,
    _requiredScope: string,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): { valid: boolean; clientId?: string; error?: string } {
    // TODO: Validate token and scope
    return { valid: false, error: "Not implemented" };
  }
}

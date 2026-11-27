/**
 * Exercise 38.2 Starter: JWT Auth & Team Tenant Isolation Filter
 */

export interface UserClaims {
  userId: string;
  teamId: string;
  roles: string[];
  accessGroups: string[];
  exp: number;
}

export class JwtTenantFilter {
  constructor(secretKey: string) {
    void secretKey; // Part of the exercise API; signature handling is a TODO.
  }

  signClaims(_claims: UserClaims): string {
    return "";
  }

  decodeAndValidate(
    _token: string,
    _requiredTeamId?: string,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): { valid: boolean; user?: UserClaims; error?: string } {
    // TODO: Verify signature, exp, and optional requiredTeamId
    return { valid: false, error: "Not implemented" };
  }

  buildSqlPredicate(_user: UserClaims): {
    whereClause: string;
    params: (string | string[])[];
  } {
    // TODO: Build secure parameterized SQL filter
    return { whereClause: "", params: [] };
  }
}

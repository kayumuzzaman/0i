// Step 5, the API gateway. The simple version leaves each service to check the token itself, and
// the recommendations service forgets. The pattern puts one signed-token check and one object-level
// check at a single entry point, then runs several copies so one stopped copy does not stop the shop.
import { correlationId, customerId, productId } from "./contract.ts";
import type { CustomerId } from "./contract.ts";
import { CUSTOMERS } from "./shop.ts";

// A request is GET unless it says otherwise; POST is how a customer places an order.
export interface GatewayRequest { method?: "GET" | "POST"; path: string; headers: Record<string, string> }
export interface GatewayResponse { status: number; headers: Record<string, string>; body: string }

export type Handler = (req: GatewayRequest) => Promise<GatewayResponse>;
export interface GatewayStats { routed: number; denied: number }
export type Gateway = Handler & { stats: GatewayStats };
export interface GatewayAuth {
  authenticate(token?: string): CustomerId | null;
  authorize(c: CustomerId, req: GatewayRequest): boolean;
}

const reply = (status: number, body: object): GatewayResponse => ({
  status, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

const tokenOf = (req: GatewayRequest): string | undefined =>
  req.headers["authorization"]?.replace(/^Bearer /, "");

// A path matches a prefix only as a whole segment: "/orders" and "/orders/o-1001" are under
// "/orders", "/ordersall" is not. A query string is not part of the path.
const pathOf = (req: GatewayRequest): string => req.path.split("?")[0]!;
const under = (req: GatewayRequest, prefix: string): boolean => {
  const path = pathOf(req);
  return path === prefix || path.startsWith(`${prefix}/`);
};

// A signed token: three parts, the last a signature over the first two. A real gateway verifies
// the signature with a key; here the shape is enough to tell a token from no token at all.
export function verifyToken(token?: string): CustomerId | null {
  const parts = token?.split(".");
  if (parts?.length !== 3 || parts[0] !== "tok" || parts[2] !== `sig-${parts[1]}`) return null;
  return CUSTOMERS.some((c) => c.id === parts[1]) ? customerId(parts[1]!) : null;
}

// The order service knows which customer each order belongs to, so this rule is its code. The
// gateway is handed the rule and calls it; it keeps no copy of the owners. Placing an order,
// POST /orders, names no order yet, so any signed-in customer may do it. Anything else under /orders
// is refused unless it names an order the customer owns, so the list of all orders is refused too.
const ORDER_OWNERS = new Map([["o-1001", "c01"], ["o-1002", "c02"]]);
export function orderOwnerRule(c: CustomerId, req: GatewayRequest): boolean {
  if (!under(req, "/orders")) return true;
  if (req.method === "POST" && pathOf(req) === "/orders") return true;
  return ORDER_OWNERS.get(pathOf(req).slice("/orders/".length)) === c;
}

export const shopAuth: GatewayAuth = { authenticate: verifyToken, authorize: orderOwnerRule };

// The simple version: every service checks for itself. Products and orders remember; the
// recommendations service does not, so a request with no token gets a 200 there.
export function servicesCheckingAuthThemselves(): Handler {
  return async (req) => {
    if (under(req, "/products")) {
      if (!verifyToken(tokenOf(req))) return reply(401, { error: "sign in first" });
      return reply(200, { products: [productId("p07")] });
    }
    if (under(req, "/orders")) {
      const c = verifyToken(tokenOf(req));
      if (!c) return reply(401, { error: "sign in first" });
      if (!orderOwnerRule(c, req)) return reply(403, { error: "not your order" });
      return reply(200, { order: pathOf(req).slice("/orders/".length), status: "received" });
    }
    if (under(req, "/recommendations")) {
      return reply(200, { picks: [productId("p01"), productId("p02")] });
    }
    return reply(404, { error: "no such path" });
  };
}

// One entry point. The token check and the object-level check happen before the route is called,
// so the services behind it do not each repeat them. They should still accept traffic only from
// the gateway, or a caller can walk around it.
export function createGateway(
  routes: { prefix: string; service: (req: GatewayRequest) => Promise<GatewayResponse> }[],
  auth: { authenticate(token?: string): CustomerId | null; authorize(c: CustomerId, req: GatewayRequest): boolean },
): Gateway {
  const stats: GatewayStats = { routed: 0, denied: 0 };
  let n = 0;
  const deny = (status: number, error: string): GatewayResponse => {
    stats.denied += 1;
    return reply(status, { error });
  };
  const handle = async (req: GatewayRequest): Promise<GatewayResponse> => {
    const c = auth.authenticate(tokenOf(req));
    if (!c) return deny(401, "sign in first");
    const route = routes.find((r) => under(req, r.prefix));
    if (!route) return deny(404, "no such path");
    if (!auth.authorize(c, req)) return deny(403, "not your order");
    const answer = await route.service(req);
    stats.routed += 1;
    return { ...answer, headers: { ...answer.headers, "x-correlation-id": correlationId(`gw-${++n}`) } };
  };
  return Object.assign(handle, { stats });
}

// Several gateway copies behind one address. Each request goes to the next copy in turn; a copy
// that does not answer is skipped, as a load balancer's health check would take it out of rotation.
// With no copy left, the caller gets a 503.
export function spreadOverCopies(copies: Handler[]): Handler {
  let next = 0;
  return async (req) => {
    for (let tried = 0; tried < copies.length; tried += 1) {
      const copy = copies[next % copies.length]!;
      next += 1;
      try {
        return await copy(req);
      } catch {
        // this copy is stopped: try the next one
      }
    }
    return reply(503, { error: "no gateway copy answered" });
  };
}

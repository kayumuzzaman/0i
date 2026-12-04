// The order core: the shop's rules for placing an order, and nothing else. It knows no database,
// no HTTP and no outside company; it reaches the world only through the ports in contract.ts.
import type {
  CatalogPort, InventoryPort, LineItem, OrderId, OrderRepository, OrderRequest, PlaceOrder, PlaceOrderResult,
  ProductId, RequestContext,
} from "./contract.ts";

export interface OrderCoreDeps {
  orders: OrderRepository;
  catalog: CatalogPort;
  inventory: InventoryPort;
  clock: () => number;
  newOrderId: () => OrderId;
}

const MAX_QUANTITY = 10;

export class OrderCore implements PlaceOrder {
  #deps: OrderCoreDeps;

  constructor(deps: OrderCoreDeps) {
    this.#deps = deps;
  }

  async placeOrder(req: OrderRequest, _ctx: RequestContext): Promise<PlaceOrderResult> {
    const { orders, catalog, inventory, clock, newOrderId } = this.#deps;
    const rejected = (reason: string): PlaceOrderResult => ({ status: "rejected", reason });
    if (req.items.length === 0) return rejected("an order needs at least one item");

    // every line: a real product, in a size it comes in, in a sensible quantity, at today's price
    const lines: (LineItem & { name: string })[] = [];
    for (const item of req.items) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) {
        return rejected(`the quantity must be 1 to ${MAX_QUANTITY}, not ${item.quantity}`);
      }
      const product = await catalog.product(item.product);
      if (!product) return rejected(`no product ${item.product}`);
      if (!product.sizes.includes(item.size)) return rejected(`${product.name} does not come in size ${item.size}`);
      lines.push({ product: product.id, size: item.size, quantity: item.quantity, unitCents: product.priceCents, name: product.name });
    }

    // enough stock: two lines for the same shoe and size count together
    const wanted = new Map<string, { product: ProductId; size: number; name: string; quantity: number }>();
    for (const l of lines) {
      const key = `${l.product}/${l.size}`;
      const w = wanted.get(key) ?? { product: l.product, size: l.size, name: l.name, quantity: 0 };
      w.quantity += l.quantity;
      wanted.set(key, w);
    }
    for (const w of wanted.values()) {
      const available = await inventory.available(w.product, w.size);
      if (available < w.quantity) return rejected(`only ${available} left of ${w.name} in size ${w.size}`);
    }

    const id = newOrderId();
    const totalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitCents, 0);
    await orders.save(
      { id, customer: req.customer, status: "pending", totalCents, createdAt: clock() },
      lines.map((l) => ({ order: id, product: l.product, size: l.size, quantity: l.quantity, unitCents: l.unitCents })),
    );
    return { status: "received", order: id, totalCents };
  }
}

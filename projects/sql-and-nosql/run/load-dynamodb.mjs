#!/usr/bin/env node
// Builds Jhuri's DynamoDB table (DATA.md §7) from src/data/shop.json and writes it to DynamoDB Local.
//   node run/load-dynamodb.mjs --dry-run      build the items and print a summary; needs no packages
//   node run/load-dynamodb.mjs                create the table "jhuri" if it is missing, then write 40 items
// Needs @aws-sdk/client-dynamodb and @aws-sdk/lib-dynamodb (npm install in this folder) and DynamoDB Local
// on http://localhost:8000. Set DYNAMO_ENDPOINT to use another address.
import fs from 'node:fs';

const shop = JSON.parse(fs.readFileSync(new URL('../src/data/shop.json', import.meta.url), 'utf8'));
const iso = (t) => t.replace(' ', 'T');                      // '2026-10-26 13:40' -> '2026-10-26T13:40', Dhaka time
const ON_THE_WAY = new Set(['placed', 'paid', 'shipped']);   // only these carry the sparse index keys

export function buildItems() {
  const names = new Map(shop.products.map((p) => [p.id, p.name]));
  const headers = shop.orders.map((o) => ({
    pk: `CUSTOMER#${o.customer_id}`,
    sk: `ORDER#${iso(o.placed_at)}#${o.id}`,
    order_id: o.id,
    status: o.status,
    placed_at: iso(o.placed_at),
    ship_city: o.ship_city,
    total: o.total,
    items: o.items.map((i) => ({ product_id: i.product_id, name: names.get(i.product_id), quantity: i.quantity, unit_price: i.unit_price })),
    ...(ON_THE_WAY.has(o.status) ? { gsi1pk: `STATUS#${o.status}`, gsi1sk: iso(o.placed_at) } : {}),
  }));
  const events = shop.delivery_events.map((e) => ({
    pk: `ORDER#${e.order_id}`,
    sk: `EVENT#${iso(e.at)}`,
    status: e.status,
    place: e.place,
    ...(e.note === null ? {} : { note: e.note }),            // no attribute rather than a NULL
  }));
  return [...headers, ...events];
}

const items = buildItems();
if (process.argv.includes('--dry-run')) {
  const count = (f) => items.filter(f).length;
  console.log(`${items.length} items: ${count((i) => i.sk.startsWith('ORDER#'))} order headers, ${count((i) => i.sk.startsWith('EVENT#'))} delivery events`);
  console.log(`in the sparse index gsi1: ${count((i) => i.gsi1pk)} (${[...new Set(items.filter((i) => i.gsi1pk).map((i) => i.gsi1pk))].join(', ')})`);
  console.log(`partition CUSTOMER#7: ${items.filter((i) => i.pk === 'CUSTOMER#7').map((i) => i.sk).join(', ')}`);
  console.log(JSON.stringify(items.find((i) => i.order_id === 1027)));
  process.exit(0);
}

const { DynamoDBClient, CreateTableCommand, DescribeTableCommand, ResourceNotFoundException } = await import('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, BatchWriteCommand } = await import('@aws-sdk/lib-dynamodb');

// DynamoDB Local accepts any credentials, but the SDK insists on some. The key may use only letters and digits.
const client = new DynamoDBClient({
  endpoint: process.env.DYNAMO_ENDPOINT || 'http://localhost:8000',
  region: 'local',
  credentials: { accessKeyId: 'jhuri', secretAccessKey: 'local' },
});
const doc = DynamoDBDocumentClient.from(client);

try {
  await client.send(new DescribeTableCommand({ TableName: 'jhuri' }));
  console.log('table jhuri exists');
} catch (err) {
  if (!(err instanceof ResourceNotFoundException)) throw err;
  await client.send(new CreateTableCommand({
    TableName: 'jhuri',
    AttributeDefinitions: ['pk', 'sk', 'gsi1pk', 'gsi1sk'].map((n) => ({ AttributeName: n, AttributeType: 'S' })),
    KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
    GlobalSecondaryIndexes: [{
      IndexName: 'gsi1',
      KeySchema: [{ AttributeName: 'gsi1pk', KeyType: 'HASH' }, { AttributeName: 'gsi1sk', KeyType: 'RANGE' }],
      Projection: { ProjectionType: 'ALL' },
    }],
    BillingMode: 'PAY_PER_REQUEST',
  }));
  console.log('created table jhuri');
}

// BatchWrite takes at most 25 puts per call, and may hand some back as UnprocessedItems: send those again.
for (let i = 0; i < items.length; i += 25) {
  let request = { jhuri: items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })) };
  for (let attempt = 0; request && Object.keys(request).length; attempt += 1) {
    if (attempt > 8) throw new Error('DynamoDB kept items unprocessed after 8 retries');
    if (attempt) await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
    const out = await doc.send(new BatchWriteCommand({ RequestItems: request }));
    request = out.UnprocessedItems;
  }
}
console.log(`wrote ${items.length} items`);
client.destroy();

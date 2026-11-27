#!/usr/bin/env python3
"""Writes src/data/shop.sql (PostgreSQL) and src/data/shop.json (the same rows, for the NoSQL seeds)
from the canonical Jhuri data below. Run it after changing the data, then re-run tools/results.mjs --all."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent

customers = [  # id, name, email, phone, city, joined_on, referred_by
 (1,'Ayesha Rahman','ayesha@mail.example','01700-000101','Dhaka','2026-01-12',None),
 (2,'Tanvir Ahmed','tanvir@mail.example','01800-000102','Chattogram','2026-01-20',None),
 (3,'Nusrat Karim','nusrat@mail.example',None,'Dhaka','2026-02-03',1),
 (4,'Rafiq Islam','rafiq@mail.example','01900-000104','Sylhet','2026-02-17',None),
 (5,'Farhana Akter','farhana@mail.example','01700-000105','Dhaka','2026-03-05',1),
 (6,'Imran Hossain','imran@mail.example','01600-000106','Khulna','2026-03-22',2),
 (7,'Sadia Chowdhury','sadia@mail.example',None,'Chattogram','2026-04-09',3),
 (8,'Kamal Uddin','kamal@mail.example','01500-000108','Rajshahi','2026-05-14',None),
 (9,'Mitu Das','mitu@mail.example','01700-000109','Dhaka','2026-06-01',5),
 (10,'Arif Khan','arif@mail.example','01800-000110','Sylhet','2026-07-19',4),
 (11,'Shirin Sultana','shirin@mail.example','01900-000111','Dhaka','2026-08-25',None),
 (12,'Joy Barua','joy@mail.example',None,'Chattogram','2026-09-30',7),
]
categories = [  # id, name, parent_id
 (1,'Electronics',None),(2,'Phones and accessories',1),(3,'Audio',1),(4,'Home and kitchen',None),
 (5,'Cookware',4),(6,'Clothing',None),(7,'Groceries',None),(8,'Books and stationery',None),(9,'Lighting',4),
]
products = [  # id, sku, name, category_id, price, stock, active
 (1,'EL-RTR-01','Pocket Wi-Fi router',1,3200,14,True),
 (2,'AU-EAR-01','Wireless earbuds',3,1800,25,True),
 (3,'PH-SMT-01','Smartphone 128 GB',2,21500,6,True),
 (4,'PH-CHG-01','USB-C charger 30 W',2,950,40,True),
 (5,'CK-RCK-01','Rice cooker 1.8 L',5,3400,9,True),
 (6,'CK-PAN-01','Steel frying pan 26 cm',5,1250,0,True),
 (7,'CL-PNJ-01','Cotton panjabi',6,1600,18,True),
 (8,'CL-SAR-01','Handloom saree',6,4200,1,True),
 (9,'GR-TEA-01','Sylhet black tea 400 g',7,380,120,True),
 (10,'GR-OIL-01','Mustard oil 1 L',7,290,75,True),
 (11,'BK-NTB-01','Notebook A5, pack of 5',8,240,200,True),
 (12,'BK-DIC-01','Bengali to English dictionary',8,650,30,True),
 (13,'LT-LMP-01','Desk lamp, LED',9,1100,22,True),
 (14,'AU-SPK-01','Bluetooth speaker',3,2600,11,True),
 (15,'CK-PRC-01','Pressure cooker 5 L',5,2900,0,False),
 (16,'CL-SCF-01','Silk scarf',6,900,15,True),
]
# id, customer, status, placed_at, delivered_at, ship_city, items [(product, qty, unit_price)], payments [(method, status, paid_at)]
O = [
 (1001,1,'delivered','2026-07-03 10:15','2026-07-05 16:40','Dhaka',[(9,2,350),(10,1,290)],[('card','captured','2026-07-03 10:16')]),
 (1002,2,'delivered','2026-07-06 14:02','2026-07-09 11:30','Chattogram',[(2,1,1650)],[('mobile_wallet','captured','2026-07-06 14:03')]),
 (1003,4,'delivered','2026-07-11 09:30','2026-07-14 15:10','Sylhet',[(5,1,3400),(6,1,1250)],[('cash_on_delivery','captured','2026-07-14 15:10')]),
 (1004,1,'delivered','2026-07-15 19:45','2026-07-17 12:05','Dhaka',[(11,3,240)],[('card','captured','2026-07-15 19:46')]),
 (1005,3,'delivered','2026-07-19 11:20','2026-07-21 17:45','Dhaka',[(7,2,1600)],[('mobile_wallet','captured','2026-07-19 11:21')]),
 (1006,5,'cancelled','2026-07-22 08:05',None,'Dhaka',[(3,1,21500)],[('card','refunded','2026-07-22 08:06')]),
 (1007,6,'delivered','2026-07-27 13:10','2026-07-31 10:20','Khulna',[(15,1,2900),(9,1,350)],[('cash_on_delivery','captured','2026-07-31 10:20')]),
 (1008,2,'delivered','2026-08-02 16:30','2026-08-05 13:15','Chattogram',[(4,2,950),(1,1,3200)],[('card','captured','2026-08-02 16:31')]),
 (1009,5,'delivered','2026-08-04 10:00','2026-08-06 18:30','Dhaka',[(3,1,21500),(4,1,950)],[('card','captured','2026-08-04 10:02')]),
 (1010,7,'delivered','2026-08-08 12:45','2026-08-11 09:40','Chattogram',[(8,1,4200)],[('mobile_wallet','captured','2026-08-08 12:46')]),
 (1011,1,'delivered','2026-08-12 09:10','2026-08-13 14:25','Dhaka',[(9,3,350),(10,2,290),(11,1,240)],[('card','captured','2026-08-12 09:11')]),
 (1012,8,'delivered','2026-08-16 15:25','2026-08-20 11:00','Rajshahi',[(12,1,650),(11,2,240)],[('cash_on_delivery','captured','2026-08-20 11:00')]),
 (1013,9,'delivered','2026-08-19 18:00','2026-08-21 16:15','Dhaka',[(14,1,2600)],[('mobile_wallet','captured','2026-08-19 18:01')]),
 (1014,4,'delivered','2026-08-23 11:40','2026-08-26 10:05','Sylhet',[(9,4,380)],[('card','captured','2026-08-23 11:41')]),
 (1015,3,'cancelled','2026-08-27 20:15',None,'Dhaka',[(5,1,3400)],[]),
 (1016,2,'delivered','2026-09-01 10:30','2026-09-04 12:50','Dhaka',[(7,1,1600),(8,1,4200)],[('card','captured','2026-09-01 10:31')]),
 (1017,5,'delivered','2026-09-03 13:15','2026-09-05 15:35','Dhaka',[(2,1,1800),(14,1,2600),(4,1,950)],[('card','failed',None),('mobile_wallet','captured','2026-09-03 13:19')]),
 (1018,7,'delivered','2026-09-07 09:50','2026-09-10 14:10','Chattogram',[(5,1,3400)],[('cash_on_delivery','captured','2026-09-10 14:10')]),
 (1019,1,'delivered','2026-09-10 17:20','2026-09-12 11:45','Dhaka',[(1,1,3200)],[('card','captured','2026-09-10 17:21')]),
 (1020,9,'delivered','2026-09-14 12:00','2026-09-16 17:20','Dhaka',[(9,2,380),(10,3,290)],[('mobile_wallet','captured','2026-09-14 12:01')]),
 (1021,6,'delivered','2026-09-18 14:35','2026-09-22 10:30','Khulna',[(12,2,650)],[('cash_on_delivery','captured','2026-09-22 10:30')]),
 (1022,10,'delivered','2026-09-21 16:10','2026-09-24 13:00','Sylhet',[(2,2,1800)],[('mobile_wallet','captured','2026-09-21 16:11')]),
 (1023,4,'delivered','2026-09-25 08:45','2026-09-28 16:55','Sylhet',[(6,1,1250),(10,2,290)],[('card','captured','2026-09-25 08:46')]),
 (1024,3,'delivered','2026-10-05 10:05','2026-10-07 15:20','Dhaka',[(3,1,21500)],[('card','captured','2026-10-05 10:07')]),
 (1025,8,'delivered','2026-10-14 19:30','2026-10-18 12:40','Rajshahi',[(7,1,1600),(11,4,240)],[('cash_on_delivery','captured','2026-10-18 12:40')]),
 (1026,5,'shipped','2026-10-25 11:15',None,'Dhaka',[(5,1,3400),(6,1,1250)],[('card','captured','2026-10-25 11:16')]),
 (1027,7,'shipped','2026-10-26 13:40',None,'Chattogram',[(14,1,2600),(2,1,1800)],[('cash_on_delivery','pending',None)]),
 (1028,2,'paid','2026-10-27 09:25',None,'Chattogram',[(12,1,650)],[('mobile_wallet','captured','2026-10-27 09:26')]),
 (1029,9,'placed','2026-10-28 21:05',None,'Dhaka',[(9,5,380)],[('cash_on_delivery','pending',None)]),
 (1030,1,'placed','2026-10-29 08:50',None,'Dhaka',[(4,1,950),(2,1,1800)],[]),
]
reviews = [  # id, product, customer, rating, body, created_at
 (1,9,1,5,'Strong and fresh. I reorder every month.','2026-07-08 09:00'),
 (2,2,2,4,'Good sound, but the case feels cheap.','2026-07-12 20:30'),
 (3,5,4,5,None,'2026-07-16 08:15'),
 (4,6,4,3,'The handle gets hot.','2026-07-16 08:20'),
 (5,11,1,4,None,'2026-07-20 13:00'),
 (6,7,3,4,None,'2026-07-24 19:10'),
 (7,3,5,5,'Fast delivery, sealed box.','2026-08-09 10:45'),
 (8,1,2,3,'Works, but the battery drains quickly.','2026-08-09 21:00'),
 (9,15,6,2,'The lid stopped sealing after two weeks.','2026-08-10 12:30'),
 (10,8,7,5,'Beautiful weave.','2026-08-14 16:00'),
 (11,12,8,5,None,'2026-08-24 09:30'),
 (12,14,9,4,None,'2026-08-25 18:20'),
 (13,9,4,4,'Good value.','2026-08-29 07:50'),
 (14,9,9,5,None,'2026-09-18 11:00'),
 (15,2,10,5,'Bought two, both fine.','2026-09-27 14:40'),
 (16,3,3,4,'Great phone, average camera.','2026-10-07 22:15'),
]

attrs = {
 1: dict(bands=['2.4 GHz', '5 GHz'], battery_mah=3000),
 2: dict(color='black', battery_hours=6, water_resistance='IPX4'),
 3: dict(storage_gb=128, ram_gb=8, screen_in=6.5, colors=['black', 'blue']),
 4: dict(watts=30, ports=['USB-C']),
 5: dict(capacity_l=1.8, watts=700),
 6: dict(diameter_cm=26, material='stainless steel', induction=True),
 7: dict(sizes=['M', 'L', 'XL'], fabric='cotton', color='white'),
 8: dict(fabric='handloom cotton', length_m=5.5, color='red'),
 9: dict(weight_g=400, origin='Sylhet'),
 10: dict(volume_ml=1000),
 11: dict(pages=120, pack_of=5, ruled=True),
 12: dict(pages=980, languages=['bn', 'en']),
 13: dict(watts=9, color_temp_k=4000),
 14: dict(battery_hours=10, watts=10, water_resistance='IPX5'),
 15: dict(capacity_l=5, material='aluminium'),
 16: dict(fabric='silk', length_cm=180, color='green'),
}
events = [  # order_id, at, status, place, note
 (1024,'2026-10-05 16:30','packed','Dhaka warehouse',None),
 (1024,'2026-10-07 09:40','out_for_delivery','Dhaka','rider R-03'),
 (1024,'2026-10-07 15:20','delivered','Dhaka',None),
 (1026,'2026-10-27 10:00','packed','Dhaka warehouse',None),
 (1026,'2026-10-29 08:15','out_for_delivery','Dhaka','rider R-03'),
 (1027,'2026-10-27 09:05','packed','Dhaka warehouse',None),
 (1027,'2026-10-27 18:30','in_transit','Dhaka hub',None),
 (1027,'2026-10-28 07:45','arrived_at_hub','Chattogram hub',None),
 (1027,'2026-10-28 10:20','out_for_delivery','Chattogram','rider R-14'),
 (1027,'2026-10-28 16:10','delivery_attempted','Chattogram','nobody home'),
]

def q(v):
    if v is None: return 'NULL'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return str(v)
    return "'" + str(v).replace("'", "''") + "'"
def ts(v): return 'NULL' if v is None else f"'{v}:00+06'"
def rows(table, cols, data):
    out = [f"INSERT INTO {table} ({', '.join(cols)}) VALUES"]
    out.append(',\n'.join('  (' + ', '.join(r) + ')' for r in data) + ';')
    return '\n'.join(out)

sql = ["""-- Jhuri: the sample shop used in every chapter of SQL and NoSQL.
-- Written by tools/make_seed.py; edit the data there, not here.
-- Money is whole taka (integer). Times are stored as timestamptz and shown in Asia/Dhaka (+06).

SET TIME ZONE 'Asia/Dhaka';

CREATE TABLE customers (
  id          integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL UNIQUE,
  phone       text,                               -- NULL: the customer gave no phone number
  city        text NOT NULL,
  joined_on   date NOT NULL,
  referred_by integer REFERENCES customers (id)   -- NULL: nobody referred this customer
);

CREATE TABLE categories (
  id        integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name      text NOT NULL UNIQUE,
  parent_id integer REFERENCES categories (id)    -- NULL: a top-level category
);

CREATE TABLE products (
  id          integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  sku         text NOT NULL UNIQUE,
  name        text NOT NULL,
  category_id integer NOT NULL REFERENCES categories (id),
  price       integer NOT NULL CHECK (price > 0),    -- today's price, in taka
  stock       integer NOT NULL CHECK (stock >= 0),
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE orders (
  id           integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  customer_id  integer NOT NULL REFERENCES customers (id),
  status       text NOT NULL CHECK (status IN ('placed', 'paid', 'shipped', 'delivered', 'cancelled')),
  placed_at    timestamptz NOT NULL,
  delivered_at timestamptz,                          -- NULL until the order is delivered
  ship_city    text NOT NULL
);

CREATE TABLE order_items (
  order_id   integer NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id integer NOT NULL REFERENCES products (id),
  quantity   integer NOT NULL CHECK (quantity > 0),
  unit_price integer NOT NULL CHECK (unit_price > 0),  -- the price when the order was placed
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE payments (
  id       integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders (id),
  method   text NOT NULL CHECK (method IN ('card', 'mobile_wallet', 'cash_on_delivery')),
  amount   integer NOT NULL CHECK (amount > 0),
  status   text NOT NULL CHECK (status IN ('pending', 'captured', 'failed', 'refunded')),
  paid_at  timestamptz                               -- NULL while pending, and for failed attempts
);

CREATE TABLE reviews (
  id          integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  product_id  integer NOT NULL REFERENCES products (id),
  customer_id integer NOT NULL REFERENCES customers (id),
  rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        text,                                  -- NULL: a rating with no text
  created_at  timestamptz NOT NULL,
  UNIQUE (product_id, customer_id)                   -- one review per customer per product
);
"""]
sql.append(rows('customers', ['id','name','email','phone','city','joined_on','referred_by'], [[q(x) for x in c] for c in customers]))
sql.append(rows('categories', ['id','name','parent_id'], [[q(x) for x in c] for c in categories]))
sql.append(rows('products', ['id','sku','name','category_id','price','stock','active'], [[q(x) for x in p] for p in products]))
sql.append(rows('orders', ['id','customer_id','status','placed_at','delivered_at','ship_city'], [[q(o[0]),q(o[1]),q(o[2]),ts(o[3]),ts(o[4]),q(o[5])] for o in O]))
sql.append(rows('order_items', ['order_id','product_id','quantity','unit_price'], [[q(o[0]),q(p),q(n),q(u)] for o in O for (p,n,u) in o[6]]))
pay, pid = [], 5000
payments_json = []
for o in O:
    total = sum(n*u for (_,n,u) in o[6])
    for (m,s,at) in o[7]:
        pid += 1
        pay.append([q(pid),q(o[0]),q(m),q(total),q(s),ts(at)])
        payments_json.append(dict(id=pid, order_id=o[0], method=m, amount=total, status=s, paid_at=at))
sql.append(rows('payments', ['id','order_id','method','amount','status','paid_at'], pay))
sql.append(rows('reviews', ['id','product_id','customer_id','rating','body','created_at'], [[q(r[0]),q(r[1]),q(r[2]),q(r[3]),q(r[4]),ts(r[5])] for r in reviews]))
sql.append("""-- New rows continue after the seeded ids.
SELECT setval(pg_get_serial_sequence('customers', 'id'), 12);
SELECT setval(pg_get_serial_sequence('categories', 'id'), 9);
SELECT setval(pg_get_serial_sequence('products', 'id'), 16);
SELECT setval(pg_get_serial_sequence('orders', 'id'), 1030);
SELECT setval(pg_get_serial_sequence('payments', 'id'), %d);
SELECT setval(pg_get_serial_sequence('reviews', 'id'), 16);

ANALYZE;
""" % pid)
(ROOT/'src/data/shop.sql').write_text('\n\n'.join(sql))

data = dict(
  customers=[dict(id=c[0],name=c[1],email=c[2],phone=c[3],city=c[4],joined_on=c[5],referred_by=c[6]) for c in customers],
  categories=[dict(id=c[0],name=c[1],parent_id=c[2]) for c in categories],
  products=[dict(id=p[0],sku=p[1],name=p[2],category_id=p[3],price=p[4],stock=p[5],active=p[6]) for p in products],
  orders=[dict(id=o[0],customer_id=o[1],status=o[2],placed_at=o[3],delivered_at=o[4],ship_city=o[5],
               items=[dict(product_id=p,quantity=n,unit_price=u) for (p,n,u) in o[6]],
               total=sum(n*u for (_,n,u) in o[6])) for o in O],
  payments=payments_json,
  reviews=[dict(id=r[0],product_id=r[1],customer_id=r[2],rating=r[3],body=r[4],created_at=r[5]) for r in reviews],
)
data['product_attrs'] = {str(k): v for k, v in attrs.items()}
data['delivery_events'] = [dict(order_id=e[0], at=e[1], status=e[2], place=e[3], note=e[4]) for e in events]
(ROOT/'src/data/shop.json').write_text(json.dumps(data, indent=1))

# ---- MongoDB: the same shop as documents (mongosh script)
cust = {c[0]: c for c in customers}; prod = {p[0]: p for p in products}; cat = {c[0]: c for c in categories}
def iso(v): return 'ISODate("%sT%s:00+06:00")' % tuple(v.split(' '))
def js(v):
    if isinstance(v, str) and v.startswith('ISODate('): return v
    if isinstance(v, dict): return '{ ' + ', '.join(f'{k}: {js(x)}' for k, x in v.items()) + ' }'
    if isinstance(v, list): return '[' + ', '.join(js(x) for x in v) + ']'
    return json.dumps(v, ensure_ascii=False)
def cat_path(cid):
    out = []
    while cid: out.insert(0, cat[cid][1]); cid = cat[cid][2]
    return out
m = ["""// Jhuri as documents, for the MongoDB chapter. Written by tools/make_seed.py from the same data as shop.sql.
//   mongosh --quiet jhuri src/data/mongo-seed.js
// Four collections. An order embeds its lines and payments and a snapshot of the customer's name;
// a product embeds its category path and its own set of attributes; reviews reference products.
db.dropDatabase();
"""]
docs = []
for p in products:
    rs = [r for r in reviews if r[1] == p[0]]
    d = dict(_id=p[0], sku=p[1], name=p[2], category=dict(id=p[3], name=cat[p[3]][1], path=cat_path(p[3])), price=p[4], stock=p[5], active=p[6], attrs=attrs[p[0]])
    if rs: d['rating'] = dict(count=len(rs), avg=round(sum(r[3] for r in rs) / len(rs), 2))
    docs.append(d)
m.append('db.products.insertMany([\n' + ',\n'.join('  ' + js(d) for d in docs) + '\n]);\n')
docs = []
for c in customers:
    d = dict(_id=c[0], name=c[1], email=c[2])
    if c[3]: d['phone'] = c[3]
    d['city'] = c[4]; d['joined_on'] = 'ISODate("%sT00:00:00+06:00")' % c[5]
    if c[6]: d['referred_by'] = c[6]
    docs.append(d)
m.append('db.customers.insertMany([\n' + ',\n'.join('  ' + js(d) for d in docs) + '\n]);\n')
docs = []
for o in O:
    total = sum(n * u for (_, n, u) in o[6])
    d = dict(_id=o[0], customer=dict(id=o[1], name=cust[o[1]][1]), status=o[2], placed_at=iso(o[3]))
    if o[4]: d['delivered_at'] = iso(o[4])
    d['ship_city'] = o[5]
    d['items'] = [dict(product_id=p, name=prod[p][2], quantity=n, unit_price=u) for (p, n, u) in o[6]]
    d['total'] = total
    pays = []
    for (mth, st, at) in o[7]:
        x = dict(method=mth, status=st, amount=total)
        if at: x['paid_at'] = iso(at)
        pays.append(x)
    d['payments'] = pays
    docs.append(d)
m.append('db.orders.insertMany([\n' + ',\n'.join('  ' + js(d) for d in docs) + '\n]);\n')
docs = []
for r in reviews:
    d = dict(_id=r[0], product_id=r[1], customer=dict(id=r[2], name=cust[r[2]][1]), rating=r[3])
    if r[4]: d['body'] = r[4]
    d['created_at'] = iso(r[5])
    docs.append(d)
m.append('db.reviews.insertMany([\n' + ',\n'.join('  ' + js(d) for d in docs) + '\n]);\n')
m.append('print(`Seeded: ${db.products.countDocuments()} products, ${db.customers.countDocuments()} customers, ${db.orders.countDocuments()} orders, ${db.reviews.countDocuments()} reviews`);\n')
(ROOT/'src/data/mongo-seed.js').write_text('\n'.join(m))
print('orders', len(O), 'items', sum(len(o[6]) for o in O), 'payments', len(pay), 'reviews', len(reviews))

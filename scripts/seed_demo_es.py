"""Creates the demo Elasticsearch index `sales-orders` (only that one) with sample docs.

Usage: python scripts/seed_demo_es.py [--url http://localhost:9200]
"""
import argparse
import json
import random
import urllib.request
from datetime import datetime, timedelta

random.seed(11)
CHANNELS = ["web", "mobile", "store", "partner"]
CATEGORIES = {"Electronics": (80, 900), "Books": (8, 40), "Home": (15, 250), "Sports": (20, 300), "Toys": (10, 80)}
CITIES = {"US": ["New York", "Austin"], "DE": ["Berlin", "Munich"], "IN": ["Chennai", "Pune"], "GB": ["London"], "JP": ["Tokyo"]}
INDEX = "sales-orders"
MAPPING = {
    "mappings": {
        "properties": {
            "order_id": {"type": "keyword"},
            "ordered_at": {"type": "date"},
            "status": {"type": "keyword"},
            "channel": {"type": "keyword"},
            "category": {"type": "keyword"},
            "product": {"type": "text", "fields": {"keyword": {"type": "keyword"}}},
            "quantity": {"type": "integer"},
            "amount": {"type": "double"},
            "customer": {"properties": {"country": {"type": "keyword"}, "city": {"type": "keyword"}, "tier": {"type": "keyword"}}},
        }
    }
}


def call(url, method="GET", body=None, ndjson=False):
    data = body.encode() if isinstance(body, str) else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/x-ndjson" if ndjson else "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        if err.code == 404 and method == "DELETE":
            return {}
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:9200")
    base = parser.parse_args().url.rstrip("/")
    call(f"{base}/{INDEX}", "DELETE")
    call(f"{base}/{INDEX}", "PUT", MAPPING)
    lines = []
    start = datetime(2025, 1, 1)
    for i in range(1, 2001):
        category = random.choice(list(CATEGORIES))
        lo, hi = CATEGORIES[category]
        qty = random.randint(1, 4)
        country = random.choice(list(CITIES))
        doc = {
            "order_id": f"SO-{i:05d}",
            "ordered_at": (start + timedelta(days=int(random.triangular(0, 708, 650)), minutes=random.randint(0, 1439))).isoformat(),
            "status": random.choice(["completed"] * 8 + ["returned", "cancelled"]),
            "channel": random.choice(CHANNELS),
            "category": category,
            "product": f"{category} {random.choice(['Pro', 'Lite', 'Max', 'Mini'])} {random.randint(1, 9)}",
            "quantity": qty,
            "amount": round(random.uniform(lo, hi) * qty, 2),
            "customer": {"country": country, "city": random.choice(CITIES[country]), "tier": random.choice(["gold", "silver", "bronze"])},
        }
        lines.append(json.dumps({"index": {"_index": INDEX}}))
        lines.append(json.dumps(doc))
    result = call(f"{base}/_bulk?refresh=true", "POST", "\n".join(lines) + "\n", ndjson=True)
    print(f"{INDEX} ready, errors={result.get('errors')}, docs={call(f'{base}/{INDEX}/_count')['count']}")

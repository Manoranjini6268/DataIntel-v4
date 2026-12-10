"""Creates the demo shop database `dataintel_demo` (only that one) with sample data.

Usage: python scripts/seed_demo_mysql.py [--host localhost --user root --password password]
"""
import argparse
import random
import subprocess
from datetime import date, timedelta

random.seed(7)
COUNTRIES = ["US", "DE", "FR", "IN", "GB", "JP"]
CATEGORIES = {"Electronics": (80, 900), "Books": (8, 40), "Home": (15, 250), "Sports": (20, 300), "Toys": (10, 80)}
STATUSES = ["PAID"] * 8 + ["REFUNDED", "CANCELLED"]


def q(value):
    return "'" + str(value).replace("'", "''") + "'"


def build_sql() -> str:
    out = [
        "CREATE DATABASE IF NOT EXISTS dataintel_demo CHARACTER SET utf8mb4;",
        "USE dataintel_demo;",
        "DROP TABLE IF EXISTS order_items, orders, products, customers;",
        """CREATE TABLE customers (id INT PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(150),
           country CHAR(2) NOT NULL, segment ENUM('CONSUMER','SMB','ENTERPRISE') NOT NULL, signed_up_at DATE NOT NULL);""",
        """CREATE TABLE products (id INT PRIMARY KEY, name VARCHAR(120) NOT NULL, category VARCHAR(40) NOT NULL,
           price DECIMAL(10,2) NOT NULL);""",
        """CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT NOT NULL, status ENUM('PAID','REFUNDED','CANCELLED') NOT NULL,
           ordered_at DATETIME NOT NULL, total DECIMAL(12,2) NOT NULL,
           FOREIGN KEY (customer_id) REFERENCES customers(id));""",
        """CREATE TABLE order_items (id INT PRIMARY KEY AUTO_INCREMENT, order_id INT NOT NULL, product_id INT NOT NULL,
           quantity INT NOT NULL, unit_price DECIMAL(10,2) NOT NULL,
           FOREIGN KEY (order_id) REFERENCES orders(id), FOREIGN KEY (product_id) REFERENCES products(id));""",
    ]
    first = ["Ava", "Liam", "Mia", "Noah", "Zoe", "Arjun", "Yuki", "Lena", "Omar", "Ella", "Hugo", "Priya"]
    last = ["Smith", "Müller", "Martin", "Patel", "Brown", "Sato", "Garcia", "Khan", "Rossi", "Lee"]
    customers = []
    for i in range(1, 201):
        name = f"{random.choice(first)} {random.choice(last)}"
        signed = date(2025, 1, 1) + timedelta(days=random.randint(0, 600))
        customers.append(f"({i},{q(name)},{q(f'user{i}@example.com')},{q(random.choice(COUNTRIES))},"
                         f"{q(random.choice(['CONSUMER'] * 3 + ['SMB', 'ENTERPRISE']))},{q(signed)})")
    out.append("INSERT INTO customers VALUES " + ",".join(customers) + ";")
    products, prices = [], {}
    pid = 0
    for category, (lo, hi) in CATEGORIES.items():
        for n in range(1, 9):
            pid += 1
            prices[pid] = round(random.uniform(lo, hi), 2)
            products.append(f"({pid},{q(f'{category} item {n}')},{q(category)},{prices[pid]})")
    out.append("INSERT INTO products VALUES " + ",".join(products) + ";")
    orders, items = [], []
    start = date(2025, 1, 1)
    for oid in range(1, 1501):
        day = start + timedelta(days=int(random.triangular(0, 708, 650)))
        lines, total = [], 0.0
        for _ in range(random.randint(1, 4)):
            p = random.randint(1, pid)
            qty = random.randint(1, 3)
            total += prices[p] * qty
            lines.append(f"({oid},{p},{qty},{prices[p]})")
        items.extend(lines)
        when = f"{day} {random.randint(8, 22):02d}:{random.randint(0, 59):02d}:00"
        orders.append(f"({oid},{random.randint(1, 200)},{q(random.choice(STATUSES))},{q(when)},{round(total, 2)})")
    out.append("INSERT INTO orders VALUES " + ",".join(orders) + ";")
    out.append("INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES " + ",".join(items) + ";")
    return "\n".join(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mysql", default=r"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe")
    parser.add_argument("--host", default="localhost")
    parser.add_argument("--user", default="root")
    parser.add_argument("--password", default="password")
    args = parser.parse_args()
    subprocess.run([args.mysql, "-h", args.host, "-u", args.user, f"-p{args.password}"],
                   input=build_sql().encode("utf-8"), check=True)
    print("dataintel_demo ready")

import sqlite3
import re
import os

DB_PATH = os.path.join(os.path.dirname(__file__), '..', 'business_ai.db')

def normalize_locations():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    c.execute('SELECT warehouse_location, COUNT(*) FROM product_inventory GROUP BY warehouse_location')
    before_counts = c.fetchall()
    print("=== BEFORE NORMALIZATION ===")
    for loc, count in before_counts:
        print(f"  {loc}: {count}")

    # Fetch all products sorted by product_id
    c.execute('SELECT product_id, warehouse_location FROM product_inventory ORDER BY product_id')
    rows = c.fetchall()

    warehouses = ['Warehouse A', 'Warehouse B', 'Warehouse C', 'Warehouse D']
    round_robin_idx = 0

    updates = []
    for product_id, loc in rows:
        loc_clean = (loc or '').strip()
        # Check if already looks like warehouse a/b/c/d
        m = re.search(r'warehouse\s*([a-d])', loc_clean, re.IGNORECASE) or re.search(r'wh(?:are)?house\s*([a-d])', loc_clean, re.IGNORECASE)
        if m:
            letter = m.group(1).upper()
            target_wh = f'Warehouse {letter}'
        else:
            # Round-robin assignment by product_id order
            target_wh = warehouses[round_robin_idx % 4]
            round_robin_idx += 1

        updates.append((target_wh, product_id))

    c.executemany('UPDATE product_inventory SET warehouse_location = ? WHERE product_id = ?', updates)
    conn.commit()

    c.execute('SELECT warehouse_location, COUNT(*) FROM product_inventory GROUP BY warehouse_location ORDER BY warehouse_location')
    after_counts = c.fetchall()
    print("\n=== AFTER NORMALIZATION ===")
    for loc, count in after_counts:
        print(f"  {loc}: {count}")

    conn.close()

if __name__ == '__main__':
    normalize_locations()


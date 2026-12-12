import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(__file__), '..', 'business_ai.db')

def backfill():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    print("=== BEFORE BACKFILL ===")
    c.execute('SELECT order_year, order_month, monthly_revenue, gross_profit, marketing_cost, salary_cost, rent_cost, net_profit FROM finance ORDER BY order_year, order_month')
    for row in c.fetchall():
        print(f"  {row[0]}-{row[1]:02d}: Rev={row[2]}, Gross={row[3]}, Mkt={row[4]}, Sal={row[5]}, Rent={row[6]}, Net={row[7]}")

    # Find rows where marketing, salary, rent are all None or 0
    c.execute('''
        SELECT order_year, order_month, gross_profit FROM finance 
        WHERE (marketing_cost IS NULL OR marketing_cost = 0)
          AND (salary_cost IS NULL OR salary_cost = 0)
          AND (rent_cost IS NULL OR rent_cost = 0)
        ORDER BY order_year, order_month
    ''')
    zero_cost_rows = c.fetchall()

    for year, month, gross in zero_cost_rows:
        # Find previous month with costs
        c.execute('''
            SELECT marketing_cost, salary_cost, rent_cost FROM finance
            WHERE ((order_year < ?) OR (order_year = ? AND order_month < ?))
              AND (marketing_cost > 0 OR salary_cost > 0 OR rent_cost > 0)
            ORDER BY order_year DESC, order_month DESC LIMIT 1
        ''', (year, year, month))
        prev = c.fetchone()
        if prev:
            mkt, sal, rent = prev
            gross_val = gross or 0.0
            fixed_costs = (mkt or 0.0) + (sal or 0.0) + (rent or 0.0)
            net = round(gross_val - fixed_costs, 2)
            c.execute('''
                UPDATE finance 
                SET marketing_cost = ?, salary_cost = ?, rent_cost = ?, net_profit = ?
                WHERE order_year = ? AND order_month = ?
            ''', (mkt, sal, rent, net, year, month))
            print(f"\nBackfilled {year}-{month:02d}: Mkt={mkt}, Sal={sal}, Rent={rent}, Net={net}")

    conn.commit()

    print("\n=== AFTER BACKFILL ===")
    c.execute('SELECT order_year, order_month, monthly_revenue, gross_profit, marketing_cost, salary_cost, rent_cost, net_profit FROM finance ORDER BY order_year, order_month')
    for row in c.fetchall():
        print(f"  {row[0]}-{row[1]:02d}: Rev={row[2]}, Gross={row[3]}, Mkt={row[4]}, Sal={row[5]}, Rent={row[6]}, Net={row[7]}")

    conn.close()

if __name__ == '__main__':
    backfill()


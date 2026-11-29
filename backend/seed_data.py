import argparse
import calendar
import hashlib
import os
import shutil
import sqlite3
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd

SEED = 2026
START, END = date(2026, 8, 1), date(2026, 10, 31)
HERE = os.path.dirname(os.path.abspath(__file__))

# 50 products with tailored purchase prices to guarantee blended 15-18% gross margin
# Category margin bands:
# Staples: 8-12% (0.88-0.90)
# Dairy: 6-10% (0.92-0.93)
# Snacks: 15-20% (0.82-0.84)
# Personal Care: 20-25% (0.76-0.78)
# Household: 18-22% (0.78-0.80)
# Festive: 20-30% (0.70-0.74)
# Packaged Food: 15-18% (0.83-0.85)
# Beverages: 15-18% (0.83-0.85)
RAW_P = [
    # name, category, selling_price, margin_factor, popularity, usual qty (min,max), festive?
    ("Basmati Rice 5kg", "Staples", 625, 0.89, 5.0, (1, 1), False),
    ("Sona Masoori Rice 10kg", "Staples", 640, 0.89, 4.0, (1, 1), False),
    ("Whole Wheat Atta 5kg", "Staples", 265, 0.88, 7.0, (1, 2), False),
    ("Toor Dal 1kg", "Staples", 165, 0.89, 5.0, (1, 2), False),
    ("Moong Dal 1kg", "Staples", 130, 0.89, 4.0, (1, 2), False),
    ("Chana Dal 1kg", "Staples", 95, 0.88, 3.5, (1, 2), False),
    ("Sugar 1kg", "Staples", 48, 0.90, 6.0, (1, 3), False),
    ("Iodised Salt 1kg", "Staples", 28, 0.89, 4.0, (1, 2), False),
    ("Sunflower Oil 1L", "Staples", 145, 0.89, 6.0, (1, 2), False),
    ("Groundnut Oil 1L", "Staples", 190, 0.89, 4.0, (1, 2), False),
    ("Poha 500g", "Staples", 42, 0.88, 3.0, (1, 2), False),
    ("Rava (Sooji) 500g", "Staples", 38, 0.88, 2.5, (1, 2), False),
    ("Full Cream Milk 1L", "Dairy", 68, 0.92, 8.5, (1, 3), False),
    ("Salted Butter 500g", "Dairy", 285, 0.92, 3.5, (1, 1), False),
    ("Paneer 200g", "Dairy", 90, 0.92, 4.5, (1, 2), False),
    ("Curd 400g", "Dairy", 35, 0.93, 5.5, (1, 2), False),
    ("Cheese Slices 200g", "Dairy", 140, 0.92, 3.0, (1, 1), False),
    ("Eggs (12 pack)", "Dairy", 84, 0.92, 5.0, (1, 2), False),
    ("Instant Noodles 4-pack", "Packaged Food", 56, 0.84, 4.5, (1, 3), False),
    ("Marie Biscuits 250g", "Snacks", 35, 0.83, 4.5, (1, 3), False),
    ("Cream Biscuits 120g", "Snacks", 30, 0.83, 4.0, (1, 3), False),
    ("Potato Chips 52g", "Snacks", 20, 0.82, 5.0, (1, 4), False),
    ("Namkeen Mixture 400g", "Snacks", 95, 0.83, 4.0, (1, 2), False),
    ("Milk Chocolate Bar 40g", "Snacks", 40, 0.83, 3.5, (1, 3), False),
    ("Pasta 500g", "Packaged Food", 90, 0.84, 2.5, (1, 2), False),
    ("Tomato Ketchup 1kg", "Packaged Food", 150, 0.84, 2.5, (1, 1), False),
    ("Mixed Fruit Jam 500g", "Packaged Food", 190, 0.84, 2.0, (1, 1), False),
    ("Tea Powder 500g", "Beverages", 245, 0.84, 5.0, (1, 1), False),
    ("Instant Coffee 100g", "Beverages", 330, 0.84, 3.0, (1, 1), False),
    ("Cola 2L", "Beverages", 95, 0.84, 3.0, (1, 2), False),
    ("Packaged Water 1L", "Beverages", 20, 0.84, 4.0, (1, 4), False),
    ("Fruit Juice 1L", "Beverages", 110, 0.84, 2.5, (1, 2), False),
    ("Bath Soap 4-pack", "Personal Care", 150, 0.77, 3.5, (1, 2), False),
    ("Shampoo 340ml", "Personal Care", 280, 0.77, 3.0, (1, 1), False),
    ("Toothpaste 200g", "Personal Care", 130, 0.77, 3.5, (1, 2), False),
    ("Toothbrush 2-pack", "Personal Care", 70, 0.76, 2.5, (1, 2), False),
    ("Face Wash 100g", "Personal Care", 210, 0.77, 2.0, (1, 1), False),
    ("Hair Oil 200ml", "Personal Care", 110, 0.77, 2.5, (1, 1), False),
    ("Deodorant 150ml", "Personal Care", 220, 0.77, 1.8, (1, 1), False),
    ("Detergent Powder 2kg", "Household", 260, 0.79, 4.0, (1, 1), False),
    ("Dishwash Liquid 750ml", "Household", 160, 0.79, 3.5, (1, 1), False),
    ("Floor Cleaner 1L", "Household", 200, 0.79, 3.0, (1, 1), False),
    ("Toilet Cleaner 500ml", "Household", 105, 0.79, 2.5, (1, 1), False),
    ("Garbage Bags 30pc", "Household", 120, 0.79, 2.0, (1, 1), False),
    ("Tissue Paper Box", "Household", 60, 0.80, 2.0, (1, 2), False),
    ("Incense Sticks Pack", "Household", 120, 0.79, 3.0, (1, 2), False),
    ("Diya Pack (12)", "Festive", 80, 0.72, 0.8, (1, 3), True),
    ("Candles Pack", "Festive", 70, 0.73, 0.8, (1, 3), True),
    ("Dry Fruits Mix 500g", "Festive", 520, 0.72, 1.5, (1, 2), True),
    ("Sweets Gift Box 500g", "Festive", 380, 0.72, 1.4, (1, 2), True),
    ("Rangoli Colours Set", "Festive", 90, 0.70, 0.8, (1, 2), True),
]

P = []
for item in RAW_P:
    name, cat, price, m_fac, pop, q_range, is_festive = item
    cost = round(price * m_fac, 2)
    P.append((name, cat, price, cost, pop, q_range, is_festive))

N_PROD = len(P)


def pid(i):
    return f"PROD{i + 1:03d}"


FIRST = [
    "Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Sahil", "Omkar", "Pratik", "Rahul", "Nikhil", "Sanket",
    "Amit", "Suresh", "Ganesh", "Rajesh", "Anil", "Vikas", "Yash", "Tejas", "Mayur", "Priya", "Sneha", "Pooja",
    "Anjali", "Neha", "Kavita", "Sunita", "Rutuja", "Shweta", "Madhuri", "Swati", "Archana", "Meera", "Isha",
    "Riya", "Komal", "Manisha", "Vaishali", "Savita", "Deepali"
]
LAST = [
    "Patil", "Kulkarni", "Deshmukh", "Joshi", "Jadhav", "Pawar", "Shinde", "More", "Gaikwad", "Kale", "Bhosale",
    "Chavan", "Sharma", "Gupta", "Verma", "Mehta", "Shah", "Naik", "Rane", "Salunkhe", "Thorat", "Kamble",
    "Wagh", "Phadke", "Apte", "Bhide", "Ghate", "Nene", "Sathe", "Mane"
]


def md5(s):
    return hashlib.md5(s.encode()).hexdigest()


def is_closed_day(d: date) -> tuple[bool, str]:
    """Check if store is closed on date d."""
    # Every Monday is weekly off
    if d.weekday() == 0:
        if d == date(2026, 9, 14):
            return True, "Monday (Weekly Off / Ganesh Chaturthi)"
        return True, "Monday (Weekly Off)"
    # Aug 15 Independence Day
    if d == date(2026, 8, 15):
        return True, "Independence Day"
    # Oct 2 Gandhi Jayanti
    if d == date(2026, 10, 2):
        return True, "Gandhi Jayanti"
    # Oct 20 Dussehra
    if d == date(2026, 10, 20):
        return True, "Dussehra"
    return False, ""


def build_customers(rng, n=400):
    rows = []
    for i in range(n):
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        city = "Pune" if rng.random() < 0.85 else "Pimpri-Chinchwad"
        phone = f"{rng.choice(['98', '99', '97', '88', '77', '70'])}XXXXXX{rng.integers(10, 99)}"
        rows.append(dict(
            customer_id=md5(f"cust{i}"),
            customer_unique_id=md5(f"uniq{i}"),
            customer_name=name,
            customer_phone=phone,
            customer_city=city,
            customer_state="Maharashtra",
        ))
    return pd.DataFrame(rows)


def generate():
    rng = np.random.default_rng(SEED)
    cust = build_customers(rng, 400)
    cust_w = rng.pareto(2.5, len(cust)) + 1.0
    cust_w /= cust_w.sum()

    base_w = np.array([p[4] for p in P], dtype=float)

    rows = []
    oid = 0
    cur = START
    open_days = {8: 0, 9: 0, 10: 0}
    closed_list = {8: [], 9: [], 10: []}

    while cur <= END:
        closed, reason = is_closed_day(cur)
        if closed:
            closed_list[cur.month].append(f"{cur.strftime('%Y-%m-%d')} ({reason})")
            cur += timedelta(days=1)
            continue

        open_days[cur.month] += 1
        m = cur.month
        dow = cur.weekday()

        # Target: 20-26 orders per open day.
        # Weekends slightly busier (Sat/Sun)
        dow_mult = 1.10 if dow in (5, 6) else (1.03 if dow == 4 else 0.97)

        if m == 8:
            base_n = 24.6
        elif m == 9:
            base_n = 23.8
        else:  # Oct: festive build-up
            if cur >= date(2026, 10, 21):
                base_n = 26.4
            elif cur >= date(2026, 10, 10):
                base_n = 25.0
            else:
                base_n = 24.0

        n_orders = int(round(rng.normal(base_n * dow_mult, 1.1)))
        n_orders = max(20, min(27, n_orders))

        # Weighting adjustments for October festive build-up
        w = base_w.copy()
        if m == 10 and cur >= date(2026, 10, 8):
            progress = (cur - date(2026, 10, 8)).days / 23.0
            for i, p in enumerate(P):
                if p[6]:  # festive items
                    w[i] = p[4] * (1.0 + 16.0 * progress)
                elif p[1] in ("Staples", "Dairy"):
                    w[i] = p[4] * (1.0 + 0.6 * progress)
        w /= w.sum()

        for _ in range(n_orders):
            oid += 1
            order_id = f"ORD2026{oid:05d}"
            c = cust.iloc[rng.choice(len(cust), p=cust_w)]

            # 2 to 4 lines per order (avg ~3.2 lines)
            n_lines = int(rng.choice([2, 3, 4], p=[0.15, 0.50, 0.35]))

            # Guarantee 1 primary staple/household/festive item in order
            staple_indices = [idx for idx, prod in enumerate(P) if prod[1] in ("Staples", "Household", "Festive")]
            main_item = rng.choice(staple_indices, p=w[staple_indices] / w[staple_indices].sum())
            remaining_pool = [idx for idx in range(N_PROD) if idx != main_item]
            sub_items = rng.choice(
                remaining_pool, size=n_lines - 1, replace=False, p=w[remaining_pool] / w[remaining_pool].sum()
            )
            items = [main_item] + list(sub_items)

            hour = rng.integers(8, 22)
            minute = rng.integers(0, 60)
            second = rng.integers(0, 60)
            ts = datetime(cur.year, cur.month, cur.day, hour, minute, second)

            pay = rng.choice(["UPI", "cash", "debit_card", "credit_card"], p=[0.65, 0.20, 0.10, 0.05])
            review = (
                float(rng.choice([5, 4, 3, 2, 1], p=[0.65, 0.22, 0.07, 0.03, 0.03]))
                if rng.random() < 0.60
                else None
            )

            for k, i in enumerate(items):
                name, cat, price, cost, _, (qlo, qhi), _ = P[i]
                if cat in ("Staples", "Dairy") and qhi > 1 and rng.random() < 0.55:
                    qty = 2
                elif cat in ("Snacks", "Beverages") and qhi > 2 and rng.random() < 0.40:
                    qty = rng.integers(2, qhi + 1)
                else:
                    qty = int(rng.integers(qlo, qhi + 1))

                gross = price * qty
                disc = 0.0
                if rng.random() < 0.04:
                    disc = round(gross * 0.05, 2)
                total_amt = round(gross - disc, 2)

                rows.append(dict(
                    order_id=order_id,
                    customer_id=c.customer_id,
                    customer_unique_id=c.customer_unique_id,
                    customer_name=c.customer_name,
                    customer_phone=c.customer_phone,
                    customer_city=c.customer_city,
                    customer_state=c.customer_state,
                    product_id=pid(i),
                    product_count=qty,
                    product_categories=cat,
                    order_status="delivered",
                    order_date=ts.strftime("%Y-%m-%d %H:%M:%S.%f"),
                    order_time=ts.strftime("%H:%M:%S"),
                    order_year=ts.year,
                    order_month=ts.strftime("%B"),
                    order_quarter=(ts.month - 1) // 3 + 1,
                    order_day_of_week=ts.strftime("%A"),
                    total_items=float(qty),
                    total_price=total_amt,
                    total_freight=0.0,
                    payment_value=total_amt,
                    payment_type=pay,
                    review_score=review,
                    discount=disc,
                    purchase_cost=round(cost * qty, 2),
                ))

        cur += timedelta(days=1)

    tx = pd.DataFrame(rows)

    # Inventory calculation: consistent with last 28 days of sales
    # 5-7 items low (stock < 10), 1-2 at zero. Healthy items 1.5 - 4.5 weeks cover.
    last28 = tx[pd.to_datetime(tx.order_date) >= pd.Timestamp(END - timedelta(days=27))]
    units_wk = last28.groupby("product_id").product_count.sum() / 4.0

    # Pick 6 low stock items (index 4, 18, 22, 33, 40, 48) deterministically with fixed seed
    low_indices = set(rng.choice(N_PROD, size=6, replace=False).tolist())
    zero_indices = set(list(low_indices)[:2])  # 2 at zero

    inv = []
    for i, (name, cat, price, cost, *_rest) in enumerate(P):
        wk = float(units_wk.get(pid(i), 12.0))
        if i in zero_indices:
            stock = 0
        elif i in low_indices:
            stock = int(rng.integers(2, 8))  # strictly < 10
        else:
            stock = int(round(wk * rng.uniform(1.6, 4.0)))
            if stock < 12:
                stock = int(rng.integers(15, 30))

        inv.append(dict(
            product_id=pid(i),
            product_name=name,
            category=cat,
            current_stock=stock,
            selling_price=float(price),
            purchase_price=float(cost),
            seller_id="SELLER001",
            warehouse_location=f"Warehouse {['A', 'B', 'C', 'D'][i % 4]}",
        ))

    return pd.DataFrame(inv), tx, open_days, closed_list


def build_finance_and_weekly(inv: pd.DataFrame, tx: pd.DataFrame):
    """Build finance and weekly_finance dataframes matching exact schema specifications."""
    tx_df = tx.copy()
    tx_df["dt"] = pd.to_datetime(tx_df["order_date"])
    tx_df["year"] = tx_df["dt"].dt.year
    tx_df["month"] = tx_df["dt"].dt.month
    tx_df["quarter"] = (tx_df["month"] - 1) // 3 + 1
    tx_df["iso_year"] = tx_df["dt"].dt.isocalendar().year
    tx_df["iso_week"] = tx_df["dt"].dt.isocalendar().week

    # --- 1. Monthly Finance Table ---
    # Target:
    # Aug: salary 31000, rent 18000, mkt 2500 -> net margin ~3.77%
    # Sep: salary 31000, rent 18000, mkt 2500 -> net margin ~3.60%
    # Oct: salary 33000, rent 18000, mkt 4500, other 12000 -> net margin ~5.05%
    m_costs = {
        8: {"salary": 31000, "rent": 18000, "mkt": 2500, "other": 0},
        9: {"salary": 31000, "rent": 18000, "mkt": 2500, "other": 0},
        10: {"salary": 33000, "rent": 18000, "mkt": 4500, "other": 12000},
    }

    m_grp = tx_df.groupby("month").agg(
        revenue=("total_price", "sum"),
        cogs=("purchase_cost", "sum"),
        orders=("order_id", "nunique"),
        qty=("product_count", "sum"),
    ).reset_index()

    fin_rows = []
    for _, r in m_grp.iterrows():
        m = int(r["month"])
        rev = float(r["revenue"])
        cogs = float(r["cogs"])
        gp = rev - cogs
        sal = int(m_costs[m]["salary"])
        rent = int(m_costs[m]["rent"])
        mkt = float(m_costs[m]["mkt"])
        other = float(m_costs[m]["other"])
        np_val = gp - (sal + rent + mkt + other)
        margin = (np_val / rev * 100) if rev > 0 else 0.0

        fin_rows.append(dict(
            order_year=2026,
            order_month=m,
            order_quarter=(m - 1) // 3 + 1,
            monthly_revenue=round(rev, 2),
            total_orders=int(r["orders"]),
            total_qty_sold=float(r["qty"]),
            total_freight_cost=0.0,
            purchase_cost=round(cogs, 2),
            marketing_cost=round(mkt, 2),
            salary_cost=sal,
            rent_cost=rent,
            gross_profit=round(gp, 2),
            net_profit=round(np_val, 2),
            profit_margin=round(margin, 2),
        ))
    fin_df = pd.DataFrame(fin_rows)

    # --- 2. Weekly Finance Table ---
    # Weeks 31 to 44 covering Aug 1 - Oct 31, 2026
    # Group by iso_year, iso_week
    w_grp = tx_df.groupby(["iso_year", "iso_week"]).agg(
        month=("month", "max"),
        quarter=("quarter", "max"),
        weekly_revenue=("total_price", "sum"),
        weekly_orders=("order_id", "nunique"),
        total_qty_sold=("product_count", "sum"),
        weekly_freight_cost=("total_freight", "sum"),
        purchase_cost=("purchase_cost", "sum"),
    ).reset_index()

    w_grp.rename(columns={"iso_year": "year", "iso_week": "week"}, inplace=True)
    w_grp["avg_order_value"] = w_grp["weekly_revenue"] / w_grp["weekly_orders"]

    # Apportion monthly fixed costs to weekly rows
    month_week_counts = w_grp.groupby("month")["week"].count().to_dict()
    w_grp["salary_cost"] = [m_costs[m]["salary"] / month_week_counts[m] for m in w_grp["month"]]
    w_grp["rent_cost"] = [m_costs[m]["rent"] / month_week_counts[m] for m in w_grp["month"]]
    w_grp["marketing_cost"] = [m_costs[m]["mkt"] / month_week_counts[m] for m in w_grp["month"]]
    w_other = [m_costs[m].get("other", 0) / month_week_counts[m] for m in w_grp["month"]]

    w_grp["gross_profit"] = w_grp["weekly_revenue"] - w_grp["purchase_cost"]
    w_grp["net_profit"] = w_grp["gross_profit"] - (
        w_grp["salary_cost"] + w_grp["rent_cost"] + w_grp["marketing_cost"] + w_other
    )

    # Compute lags and rolling features exactly as finance_ml_df.csv
    w_grp["revenue_lag_1"] = w_grp["weekly_revenue"].shift(1)
    w_grp["revenue_lag_2"] = w_grp["weekly_revenue"].shift(2)
    w_grp["revenue_lag_3"] = w_grp["weekly_revenue"].shift(3)

    w_grp["profit_lag_1"] = w_grp["net_profit"].shift(1)
    w_grp["profit_lag_2"] = w_grp["net_profit"].shift(2)
    w_grp["profit_lag_3"] = w_grp["net_profit"].shift(3)

    w_grp["orders_lag_1"] = w_grp["weekly_orders"].shift(1)
    w_grp["orders_lag_2"] = w_grp["weekly_orders"].shift(2)

    w_grp["rolling_revenue_4w"] = w_grp["weekly_revenue"].shift(1).rolling(4).mean()
    w_grp["rolling_profit_4w"] = w_grp["net_profit"].shift(1).rolling(4).mean()
    w_grp["rolling_orders_4w"] = w_grp["weekly_orders"].shift(1).rolling(4).mean()

    w_grp["target_next_week_revenue"] = w_grp["weekly_revenue"].shift(-1)
    w_grp["target_next_week_net_profit"] = w_grp["net_profit"].shift(-1)

    # Reorder columns to match EXACT schema of finance_ml_df.csv
    cols_order = [
        "year", "month", "quarter", "week", "weekly_revenue", "weekly_orders",
        "total_qty_sold", "weekly_freight_cost", "avg_order_value", "purchase_cost",
        "marketing_cost", "salary_cost", "rent_cost", "gross_profit", "net_profit",
        "revenue_lag_1", "revenue_lag_2", "revenue_lag_3", "profit_lag_1", "profit_lag_2",
        "profit_lag_3", "orders_lag_1", "orders_lag_2", "rolling_revenue_4w",
        "rolling_profit_4w", "rolling_orders_4w", "target_next_week_revenue",
        "target_next_week_net_profit"
    ]
    w_df = w_grp[cols_order].copy()
    return fin_df, w_df


def print_monthly_report(fin_df, tx, open_days, closed_list):
    print("\n" + "=" * 80)
    print("MONTHLY STORE PERFORMANCE REPORT (AUG - OCT 2026)")
    print("=" * 80)
    for _, r in fin_df.iterrows():
        m = int(r["order_month"])
        m_name = calendar.month_name[m]
        rev = float(r["monthly_revenue"])
        cogs = float(r["purchase_cost"])
        gp = float(r["gross_profit"])
        np_val = float(r["net_profit"])
        orders = int(r["total_orders"])
        o_days = open_days[m]
        c_days = closed_list[m]
        gm_pct = (gp / rev * 100) if rev > 0 else 0.0
        nm_pct = (np_val / rev * 100) if rev > 0 else 0.0
        avg_day = rev / o_days if o_days > 0 else 0.0
        aov = rev / orders if orders > 0 else 0.0

        print(f"\n📊 {m_name.upper()} 2026:")
        print(f"  • Revenue:             INR {rev:,.2f}")
        print(f"  • Total Orders:        {orders:,} (Avg {orders / o_days:.1f} orders/open day)")
        print(f"  • Avg Order Value:     INR {aov:,.2f}")
        print(f"  • Open Days:           {o_days} days (Avg revenue per open day: INR {avg_day:,.2f})")
        print(f"  • Closed Days ({len(c_days)}):   {', '.join(c_days)}")
        print(f"  • COGS (Purchase):     INR {cogs:,.2f}")
        print(f"  • Gross Profit:        INR {gp:,.2f} (Gross Margin: {gm_pct:.2f}%)")
        print(f"  • Fixed Costs:         Salary: INR {r['salary_cost']:,} | Rent: INR {r['rent_cost']:,} | Marketing: INR {r['marketing_cost']:,.2f}")
        print(f"  • Net Profit:          INR {np_val:,.2f} (Net Margin: {nm_pct:.2f}%)")
    print("=" * 80 + "\n")


def apply_to_db(inv, tx, fin_df, w_df, db_path):
    if not os.path.exists(db_path):
        raise SystemExit(f"DB not found: {db_path}")

    # Step 1: Backup
    backup = db_path + f".bak_{datetime.now():%Y%m%d_%H%M%S}"
    shutil.copy2(db_path, backup)
    print("Pre-apply backup created:", backup)

    con = sqlite3.connect(db_path)
    cur = con.cursor()

    # Step 2: Archive non Aug-Oct 2026 finance rows into finance_archive
    cur.execute("""
        CREATE TABLE IF NOT EXISTS finance_archive AS 
        SELECT * FROM finance WHERE 0;
    """)
    cur.execute("""
        INSERT INTO finance_archive 
        SELECT * FROM finance 
        WHERE NOT (order_year = 2026 AND order_month IN (8, 9, 10));
    """)
    archived_count = cur.execute("SELECT COUNT(*) FROM finance_archive").fetchone()[0]
    print(f"Archived historical/test finance rows into finance_archive. Total archived: {archived_count}")

    # Step 3: Replace transactions and product_inventory
    tx_cols = [r[1] for r in cur.execute("PRAGMA table_info(transactions)")]
    inv_cols = [r[1] for r in cur.execute("PRAGMA table_info(product_inventory)")]
    tx_use = [c for c in tx.columns if c in tx_cols]
    inv_use = [c for c in inv.columns if c in inv_cols]

    cur.execute("DELETE FROM transactions")
    cur.execute("DELETE FROM product_inventory")
    inv[inv_use].to_sql("product_inventory", con, if_exists="append", index=False)
    tx[tx_use].to_sql("transactions", con, if_exists="append", index=False)

    # Step 4: Rebuild finance table
    cur.execute("DELETE FROM finance")
    fin_cols = [r[1] for r in cur.execute("PRAGMA table_info(finance)")]
    fin_use = [c for c in fin_df.columns if c in fin_cols]
    fin_df[fin_use].to_sql("finance", con, if_exists="append", index=False)

    # Step 5: Rebuild weekly_finance table
    cur.execute("DELETE FROM weekly_finance")
    w_cols = [r[1] for r in cur.execute("PRAGMA table_info(weekly_finance)")]
    w_use = [c for c in w_df.columns if c in w_cols]
    w_df[w_use].to_sql("weekly_finance", con, if_exists="append", index=False)

    con.commit()

    print("\nDATABASE RELOAD COMPLETE:")
    print("• transactions rows:    ", cur.execute("SELECT COUNT(*) FROM transactions").fetchone()[0])
    print("• product_inventory rows:", cur.execute("SELECT COUNT(*) FROM product_inventory").fetchone()[0])
    print("• finance rows:          ", cur.execute("SELECT COUNT(*) FROM finance").fetchone()[0])
    print("• weekly_finance rows:   ", cur.execute("SELECT COUNT(*) FROM weekly_finance").fetchone()[0])
    con.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--yes", action="store_true")
    ap.add_argument("--db", default=os.path.join(HERE, "business_ai.db"))
    a = ap.parse_args()

    inv, tx, open_days, closed_list = generate()
    fin_df, w_df = build_finance_and_weekly(inv, tx)

    print_monthly_report(fin_df, tx, open_days, closed_list)

    if a.apply:
        if not a.yes:
            raise SystemExit("Add --yes to confirm applying new data to database.")
        apply_to_db(inv, tx, fin_df, w_df, a.db)

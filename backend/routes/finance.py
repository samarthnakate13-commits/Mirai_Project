# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from typing import List, Optional
from database import get_db, engine
from models.schemas import FinanceModel, FinanceCreate, FinanceResponse, FinanceCostsUpdate

router = APIRouter(prefix="/finance", tags=["Finance"])

@router.get("/", response_model=List[FinanceResponse])
def get_finance_records(
    month: Optional[str] = Query(None, description="Optional YYYY-MM filter"),
    db: Session = Depends(get_db),
):
    query = db.query(FinanceModel)
    if month:
        try:
            year_str, month_str = month.split("-", 1)
            query = query.filter(
                FinanceModel.order_year == int(year_str),
                FinanceModel.order_month == int(month_str),
            )
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid month format. Expected YYYY-MM")
    return query.all()

@router.post("/", response_model=FinanceResponse)
def create_finance_record(finance: FinanceCreate, db: Session = Depends(get_db)):
    data = finance.dict()
    data["order_quarter"] = (data["order_month"] - 1) // 3 + 1  # always derive server-side, never trust caller
    db_finance = FinanceModel(**data)
    db.add(db_finance)
    db.commit()
    db.refresh(db_finance)
    return db_finance

@router.get("/{order_year}/{order_month}", response_model=FinanceResponse)
def get_finance_record(order_year: int, order_month: int, db: Session = Depends(get_db)):
    record = db.query(FinanceModel).filter(
        FinanceModel.order_year == order_year,
        FinanceModel.order_month == order_month
    ).first()
    if not record:
        raise HTTPException(status_code=404, detail="Finance record not found")
    return record

@router.patch("/{order_year}/{order_month}", response_model=FinanceResponse)
def update_finance_costs(order_year: int, order_month: int, payload: FinanceCostsUpdate, db: Session = Depends(get_db)):
    """
    Updates marketing/salary/rent cost for a given year+month.
    If no finance record exists yet for that month (e.g. no sales
    logged yet), creates one with just these cost fields set —
    revenue/profit fields stay null/0 until a sale populates them.
    """
    record = db.query(FinanceModel).filter(
        FinanceModel.order_year == order_year,
        FinanceModel.order_month == order_month
    ).first()

    if not record:
        record = FinanceModel(
            order_year=order_year,
            order_month=order_month,
            order_quarter=(order_month - 1) // 3 + 1,
        )
        db.add(record)

    update_data = payload.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(record, field, value)

    # Recalculate net_profit using formula: gross_profit - (salary + rent + marketing)
    if record.gross_profit is not None:
        salary_c = record.salary_cost or 0
        rent_c = record.rent_cost or 0
        marketing_c = record.marketing_cost or 0
        record.net_profit = (record.gross_profit or 0) - (salary_c + rent_c + marketing_c)

    db.commit()
    db.refresh(record)
    return record


@router.get("/forecast")
def get_finance_forecast():
    """Returns next week revenue and profit forecast derived from live weekly_finance data."""
    try:
        from routes.forecasting_helper import get_live_weekly_forecast
        return get_live_weekly_forecast()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


_SHORT_MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]


def _format_month_label(month_key: str) -> str:
    try:
        yr, mo = month_key.split("-", 1)
        idx = int(mo) - 1
        if 0 <= idx < 12:
            return f"{_SHORT_MONTHS[idx]} {yr}"
    except Exception:
        pass
    return month_key


@router.get("/orders-history")
def get_orders_history(
    page: int = Query(1, ge=1),
    limit: int = Query(25, ge=1, le=200),
    month: Optional[str] = Query(None, description="Optional YYYY-MM filter or 'all'"),
    status: Optional[str] = Query(None, description="Optional status filter or 'all'"),
    search: Optional[str] = Query(None, description="Optional search over order_id, customer_name, customer_phone"),
):
    """
    Returns distinct orders grouped by order_id (newest first) with server-side
    pagination, month/status/search filtering, per-tab counts, and available months.
    """
    base_cte = """
        WITH grouped_orders AS (
            SELECT
                order_id,
                MAX(order_date) AS order_date,
                MAX(order_time) AS order_time,
                MAX(order_year) AS order_year,
                MAX(order_month) AS order_month,
                substr(CAST(MAX(order_date) AS TEXT), 1, 7) AS month_key,
                COALESCE(NULLIF(TRIM(MAX(customer_name)), ''), 'Walk-in customer') AS customer_name,
                COALESCE(NULLIF(TRIM(MAX(customer_phone)), ''), 'No phone') AS customer_phone,
                LOWER(COALESCE(NULLIF(TRIM(MAX(order_status)), ''), 'processing')) AS order_status,
                COALESCE(MAX(payment_type), 'Cash') AS payment_type,
                SUM(COALESCE(total_price, 0)) AS total_price,
                COUNT(*) AS item_count,
                MAX(product_id) AS product_id,
                MAX(product_count) AS product_count,
                MAX(product_categories) AS product_categories
            FROM transactions
            GROUP BY order_id
        )
    """

    params: dict = {}
    month_search_clauses = ["1=1"]

    if month and month.lower() != "all":
        month_search_clauses.append("month_key = :month")
        params["month"] = month.strip()

    if search and search.strip():
        q = f"%{search.strip().lower()}%"
        month_search_clauses.append(
            "(LOWER(order_id) LIKE :q OR LOWER(customer_name) LIKE :q OR LOWER(customer_phone) LIKE :q)"
        )
        params["q"] = q

    month_search_where = " AND ".join(month_search_clauses)

    status_clauses = list(month_search_clauses)
    if status and status.lower() != "all":
        status_clauses.append("order_status = :status")
        params["status"] = status.strip().lower()
    full_where = " AND ".join(status_clauses)

    offset = (page - 1) * limit
    page_params = {**params, "limit": limit, "offset": offset}

    with engine.connect() as conn:
        total_orders_all = int(
            conn.execute(text("SELECT COUNT(DISTINCT order_id) FROM transactions")).scalar() or 0
        )

        months_rows = conn.execute(
            text(
                f"""
                {base_cte}
                SELECT DISTINCT month_key
                FROM grouped_orders
                WHERE month_key IS NOT NULL AND length(month_key) = 7
                ORDER BY month_key DESC
                """
            )
        ).fetchall()
        available_months = [
            {"value": r[0], "label": _format_month_label(r[0])}
            for r in months_rows
            if r[0]
        ]

        status_rows = conn.execute(
            text(
                f"""
                {base_cte}
                SELECT order_status, COUNT(*) AS cnt
                FROM grouped_orders
                WHERE {month_search_where}
                GROUP BY order_status
                """
            ),
            params,
        ).fetchall()
        status_counts = {"all": 0, "processing": 0, "shipped": 0, "delivered": 0}
        for st, cnt in status_rows:
            c = int(cnt or 0)
            status_counts["all"] += c
            if st in status_counts:
                status_counts[st] = c

        total_filtered = int(
            conn.execute(
                text(f"{base_cte} SELECT COUNT(*) FROM grouped_orders WHERE {full_where}"),
                params,
            ).scalar()
            or 0
        )

        order_rows = conn.execute(
            text(
                f"""
                {base_cte}
                SELECT
                    order_id, order_date, order_time, order_year, order_month,
                    month_key, customer_name, customer_phone, order_status,
                    payment_type, total_price, item_count,
                    product_id, product_count, product_categories
                FROM grouped_orders
                WHERE {full_where}
                ORDER BY order_date DESC
                LIMIT :limit OFFSET :offset
                """
            ),
            page_params,
        ).mappings().all()

        orders_list = [dict(r) for r in order_rows]
        if orders_list:
            order_ids = [o["order_id"] for o in orders_list]
            placeholders = ", ".join(f":oid_{i}" for i in range(len(order_ids)))
            oid_params = {f"oid_{i}": oid for i, oid in enumerate(order_ids)}
            line_rows = conn.execute(
                text(
                    f"""
                    SELECT order_id, product_id, product_count, product_categories
                    FROM transactions
                    WHERE order_id IN ({placeholders})
                    """
                ),
                oid_params,
            ).mappings().all()
            products_by_order: dict = {}
            for lr in line_rows:
                products_by_order.setdefault(lr["order_id"], []).append(
                    {
                        "product_id": lr["product_id"],
                        "product_count": lr["product_count"],
                        "product_categories": lr["product_categories"],
                    }
                )
            for o in orders_list:
                o["products"] = products_by_order.get(o["order_id"], [])

    total_pages = max(1, (total_filtered + limit - 1) // limit)
    return {
        "orders": orders_list,
        "page": page,
        "limit": limit,
        "total_filtered": total_filtered,
        "total_orders": total_orders_all,
        "total_pages": total_pages,
        "status_counts": status_counts,
        "available_months": available_months,
    }

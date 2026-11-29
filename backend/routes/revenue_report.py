"""
Revenue Report Generator for Business AI
Generates an executive monthly revenue PDF report using ReportLab and Matplotlib.
Includes KPIs, revenue trend chart, top 5 products, payment breakdown, and MoM comparison.
Excludes test rows using the shared filter helper.
"""
import calendar
import io
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional, Tuple

os.environ["MPLCONFIGDIR"] = "/tmp/matplotlib"
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as ticker
import pandas as pd
from sqlalchemy import text

from database import engine
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image, HRFlowable, KeepTogether
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT
from reportlab.pdfgen import canvas


# Shared test exclusion filter helper
def get_clean_tx_filter(table_alias: str = "") -> str:
    prefix = f"{table_alias}." if table_alias else ""
    return f"({prefix}customer_name != 'Test Multi' AND {prefix}order_id NOT IN ('ORD001', 'ORD002'))"


def _format_inr(val: float) -> str:
    """Format float or int as INR currency with commas."""
    if pd.isna(val) or val is None:
        return "INR 0"
    return f"INR {val:,.2f}"


def _format_inr_short(val: float) -> str:
    """Format float as compact INR string for chart axes."""
    if val >= 1_000_000:
        return f"{val/1_000_000:.1f}M"
    if val >= 1_000:
        return f"{val/1_000:.0f}k"
    return f"{val:.0f}"


class NumberedCanvas(canvas.Canvas):
    """Two-pass canvas to dynamically calculate total page count for footers."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, page_count: int):
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#64748b"))

        # Footer divider line
        self.setStrokeColor(colors.HexColor("#e2e8f0"))
        self.setLineWidth(0.6)
        self.line(15 * mm, 16 * mm, 195 * mm, 16 * mm)

        # Footer Left: Data source and date range
        meta_left = getattr(self, "footer_meta_left", "Data source: backend/business_ai.db")
        self.drawString(15 * mm, 11 * mm, meta_left)

        # Footer Right: Page number
        page_str = f"Page {self._pageNumber} of {page_count}"
        self.drawRightString(195 * mm, 11 * mm, page_str)

        self.restoreState()


def generate_revenue_chart(df: pd.DataFrame, period_label: str, year: int, month: int) -> Optional[io.BytesIO]:
    """
    Generate daily revenue trend chart showing ONLY the day numbers (1, 2, 3 ... 31) on x-axis.
    Closed days have zero transactions and show an empty bar.
    """
    last_day = calendar.monthrange(year, month)[1]

    # Map all days 1..last_day
    day_rev = {d: 0.0 for d in range(1, last_day + 1)}
    if not df.empty:
        for _, row in df.iterrows():
            try:
                # order_date_day is YYYY-MM-DD
                d_str = str(row["order_date_day"])
                d_num = int(d_str.split("-")[2])
                day_rev[d_num] = day_rev.get(d_num, 0.0) + float(row["total_price"])
            except Exception:
                pass

    days = list(range(1, last_day + 1))
    y_vals = [day_rev[d] for d in days]

    plt.style.use("seaborn-v0_8-whitegrid" if "seaborn-v0_8-whitegrid" in plt.style.available else "default")
    fig, ax = plt.subplots(figsize=(7.2, 2.2), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    ax.set_facecolor("#ffffff")

    # Bar plot with brand accent color
    bars = ax.bar(
        days,
        y_vals,
        width=0.65,
        color="#f2643a",
        edgecolor="#d84f27",
        linewidth=0.5,
        alpha=0.92,
        zorder=3
    )

    max_y = max(y_vals) if y_vals else 1
    ax.set_xticks(days)
    ax.set_xticklabels([str(d) for d in days], fontsize=6.5, color="#475569")
    ax.set_ylabel("Revenue (INR)", fontsize=7.5, color="#475569", labelpad=4)
    ax.yaxis.set_major_formatter(ticker.FuncFormatter(lambda y, _: _format_inr_short(y)))
    ax.tick_params(axis="both", which="both", labelsize=6.5, colors="#64748b")
    ax.set_ylim(0, max_y * 1.15)
    ax.set_xlim(0.3, last_day + 0.7)

    # Clean borders
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#e2e8f0")
    ax.spines["bottom"].set_color("#cbd5e1")
    ax.grid(axis="y", linestyle="--", alpha=0.5, color="#e2e8f0", zorder=0)

    plt.title(f"Daily Revenue Trend ({period_label})", fontsize=9.5, fontweight="bold", color="#1e293b", pad=6)
    plt.tight_layout()

    buf = io.BytesIO()
    plt.savefig(buf, format="png", dpi=200, bbox_inches="tight")
    plt.close(fig)
    buf.seek(0)
    return buf


def generate_revenue_report_pdf(
    month_str: str,
    business_name: Optional[str] = None,
    output_path: Optional[str] = None
) -> Tuple[str, bytes]:
    """
    Generate Monthly Revenue Report PDF for month_str ('YYYY-MM').
    Returns tuple of (file_path, pdf_bytes).
    """
    try:
        parts = month_str.strip().split("-")
        year = int(parts[0])
        month = int(parts[1])
    except Exception as e:
        raise ValueError(f"Invalid month format '{month_str}'. Expected 'YYYY-MM'.") from e

    month_name = calendar.month_name[month]
    period_label = f"{month_name} {year}"
    last_day = calendar.monthrange(year, month)[1]
    start_date = f"{year}-{month:02d}-01"
    end_date = f"{year}-{month:02d}-{last_day:02d}"

    # Query business name if not supplied
    if not business_name:
        try:
            with engine.connect() as conn:
                res = conn.execute(text("SELECT business_name FROM users WHERE business_name IS NOT NULL LIMIT 1")).fetchone()
                if res and res[0]:
                    business_name = res[0]
        except Exception:
            business_name = "Mirai Retail"
    if not business_name:
        business_name = "Mirai Retail"

    # Query Clean Transactions for requested month
    tx_filter = get_clean_tx_filter("t")
    query = text(f"""
        SELECT 
            t.order_id,
            substr(t.order_date, 1, 10) as order_date_day,
            t.order_date,
            t.total_price,
            t.product_id,
            COALESCE(t.product_count, 1) as product_count,
            COALESCE(t.payment_type, 'UPI') as payment_type,
            COALESCE(p.product_name, t.product_id) as product_name
        FROM transactions t
        LEFT JOIN product_inventory p ON t.product_id = p.product_id
        WHERE {tx_filter} AND date(t.order_date) BETWEEN :start_d AND :end_d
        ORDER BY t.order_date ASC
    """)
    with engine.connect() as conn:
        df = pd.read_sql_query(query, conn, params={"start_d": start_date, "end_d": end_date})

    # Query Previous Month Data for MoM Comparison
    prev_month = 12 if month == 1 else month - 1
    prev_year = year - 1 if month == 1 else year
    prev_last_day = calendar.monthrange(prev_year, prev_month)[1]
    prev_start_date = f"{prev_year}-{prev_month:02d}-01"
    prev_end_date = f"{prev_year}-{prev_month:02d}-{prev_last_day:02d}"
    prev_month_label = f"{calendar.month_name[prev_month]} {prev_year}"

    with engine.connect() as conn:
        prev_df = pd.read_sql_query(
            text(f"""
                SELECT SUM(t.total_price) as total_rev, COUNT(DISTINCT t.order_id) as orders
                FROM transactions t
                WHERE {tx_filter} AND date(t.order_date) BETWEEN :p_start AND :p_end
            """),
            conn,
            params={"p_start": prev_start_date, "p_end": prev_end_date}
        )

    prev_revenue = float(prev_df["total_rev"].iloc[0]) if not prev_df.empty and pd.notna(prev_df["total_rev"].iloc[0]) else 0.0
    prev_orders = int(prev_df["orders"].iloc[0]) if not prev_df.empty and pd.notna(prev_df["orders"].iloc[0]) else 0

    # KPI Computations
    total_revenue = float(df["total_price"].sum()) if not df.empty else 0.0
    total_orders = int(df["order_id"].nunique()) if not df.empty else 0
    aov = (total_revenue / total_orders) if total_orders > 0 else 0.0
    total_units = int(df["product_count"].sum()) if not df.empty else 0

    # Ensure invoices directory exists
    invoices_dir = Path(__file__).resolve().parents[1] / "invoices"
    invoices_dir.mkdir(parents=True, exist_ok=True)

    filename = f"Revenue_Report_{month_name}_{year}.pdf"
    file_path = output_path or str(invoices_dir / filename)

    doc = SimpleDocTemplate(
        file_path,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=22 * mm,
    )

    styles = getSampleStyleSheet()

    # Custom typography styles
    style_title = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=20,
        leading=24,
        textColor=colors.HexColor("#0f172a"),
        alignment=TA_LEFT,
        spaceAfter=2,
    )
    style_subtitle = ParagraphStyle(
        "ReportSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=16,
        textColor=colors.HexColor("#f2643a"),
        alignment=TA_LEFT,
    )
    style_meta_right = ParagraphStyle(
        "MetaRight",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#64748b"),
        alignment=TA_RIGHT,
    )
    style_section_h2 = ParagraphStyle(
        "SectionH2",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=16,
        textColor=colors.HexColor("#0f172a"),
        spaceBefore=10,
        spaceAfter=5,
    )
    style_kpi_num = ParagraphStyle(
        "KpiNum",
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
        textColor=colors.HexColor("#0f172a"),
        alignment=TA_CENTER,
    )
    style_kpi_label = ParagraphStyle(
        "KpiLabel",
        fontName="Helvetica-Bold",
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#64748b"),
        alignment=TA_CENTER,
    )
    style_th = ParagraphStyle(
        "TableHeader",
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#ffffff"),
        alignment=TA_LEFT,
    )
    style_th_right = ParagraphStyle(
        "TableHeaderRight",
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#ffffff"),
        alignment=TA_RIGHT,
    )
    style_td = ParagraphStyle(
        "TableCell",
        fontName="Helvetica",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#1e293b"),
        alignment=TA_LEFT,
    )
    style_td_right = ParagraphStyle(
        "TableCellRight",
        fontName="Helvetica",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#1e293b"),
        alignment=TA_RIGHT,
    )
    style_mom_text = ParagraphStyle(
        "MoMText",
        fontName="Helvetica",
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#1e293b"),
    )

    elements = []

    # ----------------------------------------------------
    # 1. HEADER (Business Name + Report Title + Period + Timestamp)
    # ----------------------------------------------------
    now_str = datetime.now().strftime("%d %b %Y, %I:%M %p")
    header_table_data = [
        [
            Paragraph(f"<b>{business_name}</b>", style_title),
            Paragraph(f"Generated: <b>{now_str}</b><br/>Period: <b>{period_label}</b>", style_meta_right),
        ],
        [
            Paragraph(f"Monthly Revenue Report — {period_label}", style_subtitle),
            Paragraph(f"Date Range: {start_date} to {end_date}", style_meta_right),
        ]
    ]
    header_table = Table(header_table_data, colWidths=[105 * mm, 75 * mm])
    header_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
        ("TOPPADDING", (0, 0), (-1, -1), 1),
    ]))
    elements.append(header_table)
    elements.append(Spacer(1, 4 * mm))
    elements.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#f2643a"), spaceBefore=1, spaceAfter=4 * mm))

    # ----------------------------------------------------
    # 2. KPI ROW (Total Revenue, Number of Orders, AOV, Units Sold)
    # ----------------------------------------------------
    kpi_data = [
        [
            Paragraph("TOTAL REVENUE", style_kpi_label),
            Paragraph("TOTAL ORDERS", style_kpi_label),
            Paragraph("AVG ORDER VALUE", style_kpi_label),
            Paragraph("UNITS SOLD", style_kpi_label),
        ],
        [
            Paragraph(_format_inr(total_revenue), style_kpi_num),
            Paragraph(f"{total_orders:,}", style_kpi_num),
            Paragraph(_format_inr(aov), style_kpi_num),
            Paragraph(f"{total_units:,}", style_kpi_num),
        ]
    ]
    kpi_table = Table(kpi_data, colWidths=[45 * mm, 45 * mm, 45 * mm, 45 * mm])
    kpi_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
        ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#e2e8f0")),
        ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("TOPPADDING", (0, 0), (-1, -1), 3 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3 * mm),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    elements.append(kpi_table)
    elements.append(Spacer(1, 4 * mm))

    # ----------------------------------------------------
    # 3. CHART: REVENUE TREND
    # ----------------------------------------------------
    chart_buf = generate_revenue_chart(df, period_label, year, month)
    if chart_buf:
        chart_img = Image(chart_buf, width=180 * mm, height=56 * mm)
        elements.append(chart_img)
        elements.append(Spacer(1, 3 * mm))

    # ----------------------------------------------------
    # 4. TOP 5 PRODUCTS TABLE
    # ----------------------------------------------------
    elements.append(Paragraph("Top 5 Products by Revenue", style_section_h2))

    if not df.empty:
        prod_grp = (
            df.groupby("product_name")
            .agg(units=("product_count", "sum"), revenue=("total_price", "sum"))
            .reset_index()
            .sort_values("revenue", ascending=False)
            .head(5)
        )
        prod_table_rows = [
            [
                Paragraph("#", style_th),
                Paragraph("Product Name", style_th),
                Paragraph("Units Sold", style_th_right),
                Paragraph("Revenue (INR)", style_th_right),
                Paragraph("Share (%)", style_th_right),
            ]
        ]
        for idx, r in enumerate(prod_grp.itertuples(), 1):
            share_pct = (r.revenue / total_revenue * 100) if total_revenue > 0 else 0.0
            prod_table_rows.append([
                Paragraph(str(idx), style_td),
                Paragraph(str(r.product_name), style_td),
                Paragraph(f"{int(r.units):,}", style_td_right),
                Paragraph(_format_inr(r.revenue), style_td_right),
                Paragraph(f"{share_pct:.1f}%", style_td_right),
            ])
    else:
        prod_table_rows = [
            [
                Paragraph("#", style_th),
                Paragraph("Product Name", style_th),
                Paragraph("Units Sold", style_th_right),
                Paragraph("Revenue (INR)", style_th_right),
                Paragraph("Share (%)", style_th_right),
            ],
            [
                Paragraph("-", style_td),
                Paragraph("No sales transactions recorded for this period.", style_td),
                Paragraph("0", style_td_right),
                Paragraph("INR 0.00", style_td_right),
                Paragraph("0.0%", style_td_right),
            ]
        ]

    prod_table = Table(prod_table_rows, colWidths=[10 * mm, 75 * mm, 25 * mm, 45 * mm, 25 * mm])
    prod_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 2 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2 * mm),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#ffffff"), colors.HexColor("#f8fafc")]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
    ]))
    elements.append(prod_table)
    elements.append(Spacer(1, 4 * mm))

    # ----------------------------------------------------
    # 5. PAYMENT METHOD BREAKDOWN & PREVIOUS MONTH COMPARISON
    # ----------------------------------------------------
    # Left: Payment Breakdown | Right: MoM Comparison (Two columns side-by-side)
    pay_rows = [
        [
            Paragraph("Payment Method", style_th),
            Paragraph("Orders", style_th_right),
            Paragraph("Total (INR)", style_th_right),
            Paragraph("Share", style_th_right),
        ]
    ]
    if not df.empty:
        pay_grp = (
            df.groupby("payment_type")
            .agg(order_cnt=("order_id", "nunique"), revenue=("total_price", "sum"))
            .reset_index()
            .sort_values("revenue", ascending=False)
        )
        for p in pay_grp.itertuples():
            p_share = (p.revenue / total_revenue * 100) if total_revenue > 0 else 0.0
            pay_rows.append([
                Paragraph(str(p.payment_type), style_td),
                Paragraph(str(p.order_cnt), style_td_right),
                Paragraph(_format_inr(p.revenue), style_td_right),
                Paragraph(f"{p_share:.1f}%", style_td_right),
            ])
    else:
        pay_rows.append([
            Paragraph("N/A", style_td),
            Paragraph("0", style_td_right),
            Paragraph("INR 0.00", style_td_right),
            Paragraph("0.0%", style_td_right),
        ])

    pay_table = Table(pay_rows, colWidths=[28 * mm, 15 * mm, 30 * mm, 17 * mm])
    pay_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#334155")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 1.8 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.8 * mm),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#ffffff"), colors.HexColor("#f8fafc")]),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
    ]))

    # Right side: MoM Comparison Card
    if prev_revenue > 0:
        inr_diff = total_revenue - prev_revenue
        pct_diff = (inr_diff / prev_revenue) * 100
        sign_str = "+" if inr_diff >= 0 else ""
        diff_color = "#16a34a" if inr_diff >= 0 else "#dc2626"

        mom_content = [
            Paragraph(f"<b>Comparison vs Previous Month ({prev_month_label}):</b>", style_mom_text),
            Spacer(1, 1.5 * mm),
            Paragraph(f"• Previous Month Revenue: <b>{_format_inr(prev_revenue)}</b> ({prev_orders} orders)", style_mom_text),
            Paragraph(f"• Current Month Revenue: <b>{_format_inr(total_revenue)}</b> ({total_orders} orders)", style_mom_text),
            Spacer(1, 1.5 * mm),
            Paragraph(f"• Revenue Change: <font color='{diff_color}'><b>{sign_str}{_format_inr(inr_diff)} ({sign_str}{pct_diff:.1f}%)</b></font>", style_mom_text),
            Paragraph(f"• Order Volume Change: <b>{total_orders - prev_orders:+d} orders</b>", style_mom_text),
        ]
    else:
        mom_content = [
            Paragraph(f"<b>Comparison vs Previous Month ({prev_month_label}):</b>", style_mom_text),
            Spacer(1, 2 * mm),
            Paragraph(f"No transactions recorded for {prev_month_label}. Comparison baseline is not available.", style_mom_text),
        ]

    mom_card_table = Table([[mom_content]], colWidths=[85 * mm])
    mom_card_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
        ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#cbd5e1")),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5 * mm),
        ("LEFTPADDING", (0, 0), (-1, -1), 3 * mm),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3 * mm),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))

    bottom_side_table = Table([
        [
            Paragraph("Payment Method Breakdown", style_section_h2),
            Paragraph("Month-over-Month Comparison", style_section_h2),
        ],
        [pay_table, mom_card_table]
    ], colWidths=[92 * mm, 88 * mm])

    bottom_side_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 1 * mm),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1 * mm),
    ]))
    elements.append(KeepTogether(bottom_side_table))

    # Pass footer data to custom canvas
    def _canvas_factory(*args, **kwargs):
        c = NumberedCanvas(*args, **kwargs)
        c.footer_meta_left = f"Data source: backend/business_ai.db | Date range: {start_date} to {end_date}"
        return c

    doc.build(elements, canvasmaker=_canvas_factory)

    with open(file_path, "rb") as f:
        pdf_bytes = f.read()

    return file_path, pdf_bytes

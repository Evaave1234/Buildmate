"""Generate sample PDFs that mirror the two PRD reference invoices (different layouts).
Run: python3 tests/fixtures/make_invoices.py"""
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib import colors
import os
HERE = os.path.dirname(__file__)
W, H = A4

def cmw():
    c = canvas.Canvas(os.path.join(HERE, "cmw-geotechnical-00067784.pdf"), pagesize=A4)
    c.setFillColor(colors.HexColor("#0b4f6c")); c.rect(0, H-90, W, 90, fill=1, stroke=0)
    c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 20); c.drawString(40, H-50, "CMW Geotechnical NZ Limited")
    c.setFont("Helvetica", 9); c.drawString(40, H-68, "Level 2, 1 Example Street, Newmarket, Auckland 1023  |  GST No: 111-222-333")
    c.setFillColor(colors.black); c.setFont("Helvetica-Bold", 16); c.drawRightString(W-40, H-125, "TAX INVOICE")
    c.setFont("Helvetica", 10)
    y = H-160
    for k, v in [("Invoice Number", "00067784"), ("Invoice Date", "16/11/2026"), ("Terms", "20 Days")]:
        c.drawString(360, y, k + ":"); c.drawRightString(W-40, y, v); y -= 16
    c.setFont("Helvetica-Bold", 10); c.drawString(40, H-160, "Bill To:")
    c.setFont("Helvetica", 10)
    for i, l in enumerate(["Kiwi Build Ltd", "PO Box 1234", "Albany, Auckland 0752"]): c.drawString(40, H-176-i*14, l)
    c.setFont("Helvetica-Bold", 10); c.drawString(40, H-250, "Project:"); c.setFont("Helvetica", 10)
    c.drawString(100, H-250, "7 Bonito & 9 Cantina, Bayview"); c.drawString(40, H-266, "Project Number:  AKL2022-0164")
    c.setFillColor(colors.HexColor("#e8eef2")); c.rect(40, H-310, W-80, 20, fill=1, stroke=0); c.setFillColor(colors.black)
    c.setFont("Helvetica-Bold", 10); c.drawString(48, H-304, "Description"); c.drawRightString(W-48, H-304, "Amount (NZD)")
    c.setFont("Helvetica", 10); c.drawString(48, H-330, "Professional services"); c.drawRightString(W-48, H-330, "1,500.00")
    c.drawString(48, H-345, "Geotechnical site investigation and reporting, period to 31 October 2026")
    y = H-420
    for k, v, b in [("Subtotal", "1,500.00", 0), ("GST 15%", "225.00", 0), ("Total Including GST", "1,725.00", 1), ("Amount Applied", "0.00", 0), ("Amount Due", "1,725.00", 1)]:
        c.setFont("Helvetica-Bold" if b else "Helvetica", 10); c.drawString(360, y, k); c.drawRightString(W-48, y, "$" + v); y -= 18
    c.setFont("Helvetica", 8); c.drawString(40, 60, "Please pay to 12-3456-7890123-00 quoting invoice number. Payment terms: 20 days from invoice date.")
    c.save()

def rcmc():
    c = canvas.Canvas(os.path.join(HERE, "rcmc-INV-008425.pdf"), pagesize=A4)
    c.setFont("Helvetica-Bold", 26); c.drawString(40, H-70, "Invoice")
    c.setFont("Helvetica-Bold", 11); c.drawRightString(W-40, H-55, "R CM C Limited")
    c.setFont("Helvetica", 9)
    for i, l in enumerate(["Chartered Accountants", "88 Sample Road, Takapuna 0622", "GST Number 98-765-432"]): c.drawRightString(W-40, H-70-i*12, l)
    c.setFont("Helvetica", 10)
    for i, l in enumerate(["Kiwi Build Ltd", "Attention: Accounts"]): c.drawString(40, H-120-i*14, l)
    labels = [("Invoice Number", "INV-008425"), ("Issue Date", "28 Oct 2026"), ("Due Date", "11 Nov 2026"), ("Reference", "GST Aug-Sept & Disbursement")]
    for i, (k, v) in enumerate(labels):
        c.setFont("Helvetica-Bold", 9); c.drawString(300 + (i % 2) * 140, H-120 - (i // 2) * 34, k)
        c.setFont("Helvetica", 9); c.drawString(300 + (i % 2) * 140, H-132 - (i // 2) * 34, v)
    y = H-220
    c.setFont("Helvetica-Bold", 9)
    for x, t in [(40, "Description"), (360, "Quantity"), (430, "Unit Price"), (W-40, "Amount NZD")]:
        (c.drawRightString if x == W-40 else c.drawString)(x, y, t)
    c.line(40, y-5, W-40, y-5); c.setFont("Helvetica", 9)
    rows = [("Preparation of GST return for the period 1/8/2026 to 30/9/2026", "1.00", "352.00", "352.00"),
            ("Xero Subscriptions", "2.00", "35.00", "70.00")]
    y -= 22
    for d, q, u, a in rows:
        c.drawString(40, y, d); c.drawString(360, y, q); c.drawString(430, y, u); c.drawRightString(W-40, y, a); y -= 20
    c.line(300, y, W-40, y); y -= 18
    for k, v, b in [("Subtotal", "422.00", 0), ("TOTAL GST 15%", "63.30", 0), ("TOTAL NZD", "485.30", 1), ("Amount Due NZD", "485.30", 1)]:
        c.setFont("Helvetica-Bold" if b else "Helvetica", 10); c.drawString(330, y, k); c.drawRightString(W-40, y, v); y -= 18
    c.setFont("Helvetica", 8); c.drawString(40, 70, "Due Date: 11 Nov 2026. Payment by direct credit to 02-1234-0567890-000.")
    c.save()

cmw(); rcmc(); print("written")

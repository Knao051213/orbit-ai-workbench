"""Bounded local document parsing and Office exports."""

import csv
import io
import re
from decimal import Decimal, InvalidOperation
from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt
from fastapi import HTTPException
from markdown_it import MarkdownIt
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from pypdf import PdfReader

MD = MarkdownIt().enable("table")
MAX_CHARS = 30000


def table_text(rows):
    rows = [
        [str(x) if x is not None else "" for x in row] for row in rows if any(x is not None for x in row)
    ]
    if not rows:
        return ""
    if len(rows) > 2501 or max(len(row) for row in rows) > 100:
        raise ValueError("表格超过 2500 条数据或 100 列，请拆分。")
    header, *records = rows
    stats = [f"数据行数 {len(records)}"]
    for i, name in enumerate(header):
        cells = [row[i].strip() for row in records if i < len(row) and row[i].strip()]
        if not cells or not name.strip():
            continue
        try:
            values = [Decimal(v) for v in cells]
            if all(v.is_finite() and abs(v) < Decimal("1e24") for v in values):
                stats.append(
                    f"{name} 合计 {sum(values)}，非空 {len(values)}，最小 {min(values)}，最大 {max(values)}"
                )
        except (InvalidOperation, OverflowError):
            continue
    return "\n".join(stats + ["\t".join(row) for row in rows])


def extract(name, raw):
    suffix = Path(name).suffix.lower()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(400, "附件最大为 5 MB。")
    data = io.BytesIO(raw)
    try:
        if suffix in (".docx", ".xlsx"):
            with ZipFile(data) as archive:
                if sum(item.file_size for item in archive.infolist()) > 40 * 1024 * 1024:
                    raise ValueError("文档解压后过大，请拆分。")
        if suffix == ".docx":
            doc = Document(data)
            lines = [p.text for p in doc.paragraphs]
            for table in doc.tables:
                lines.extend("\t".join(cell.text for cell in row.cells) for row in table.rows)
            body = "\n".join(lines)
        elif suffix == ".pdf":
            pdf = PdfReader(data)
            if len(pdf.pages) > 80:
                raise ValueError("PDF 超过 80 页，请拆分后上传。")
            body = "\n".join(page.extract_text() or "" for page in pdf.pages)
        elif suffix == ".xlsx":
            book = load_workbook(data, data_only=True, read_only=True)
            sheets = []
            for sheet in book:
                if (sheet.max_row or 0) > 2501 or (sheet.max_column or 0) > 100:
                    raise ValueError("表格超过 2500 条数据或 100 列，请拆分。")
                sheets.append(f"工作表 {sheet.title}\n" + table_text(sheet.values))
            book.close()
            body = "\n".join(sheets)
        elif suffix in (".txt", ".md", ".csv"):
            try:
                body = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                body = raw.decode("gb18030")
            if suffix == ".csv":
                body = table_text(csv.reader(io.StringIO(body)))
        else:
            raise ValueError("支持 TXT、MD、CSV、XLSX、DOCX 和文字版 PDF。")
        if not body.strip():
            raise ValueError("未识别到文字，请上传含文本的文件。")
        if len(body) > MAX_CHARS:
            raise ValueError("解析后的文本超过 3 万字，请拆分后上传。")
        return body.strip()
    except Exception as exc:  # noqa: BLE001 - normalize format-specific parser errors
        if type(exc) is ValueError:
            raise HTTPException(400, str(exc)[:120])
        raise HTTPException(400, "文件无法读取，请检查格式或是否已加密。")


def blocks(markdown):
    tokens = MD.parse(markdown)
    table, row = [], []
    for index, token in enumerate(tokens):
        kind = token.type
        if kind == "tr_open":
            row = []
        elif kind == "tr_close":
            table.append(row)
        elif kind == "table_close":
            yield "table", table
            table = []
        elif kind in ("fence", "code_block"):
            yield "code", token.content
        elif kind == "inline":
            parent = tokens[index - 1].tag
            content = "".join(
                "\n" if c.type in ("hardbreak", "softbreak") else c.content for c in token.children
            )
            if parent in ("td", "th"):
                row.append(content)
            elif parent.startswith("h"):
                yield parent, content
            else:
                bullet = index > 1 and tokens[index - 2].type == "list_item_open"
                yield "item" if bullet else "paragraph", content


def export(task, fmt):
    body = task["steps"][-1]["output"]
    body = re.sub(r"[\x00-\x08\x0b-\x0c\x0e-\x1f]", "", body)
    if fmt == "md":
        return body.encode("utf-8"), "text/markdown; charset=utf-8"
    stream = io.BytesIO()
    if fmt == "docx":
        doc = Document()
        style = doc.styles["Normal"]
        style.font.name = "Calibri"
        style.font.size = Pt(11)
        style.element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")
        if not body.lstrip().startswith("# "):
            doc.add_heading(task["title"], 0)
        for kind, content in blocks(body):
            if kind == "table":
                table = doc.add_table(rows=len(content), cols=len(content[0]))
                table.style = "Light Shading Accent 1"
                for i, row in enumerate(content):
                    for j, cell in enumerate(row):
                        table.cell(i, j).text = cell
            elif kind.startswith("h"):
                doc.add_heading(content, int(kind[1]))
            else:
                doc.add_paragraph(content, style="List Bullet" if kind == "item" else "Normal")
        doc.save(stream)
        return (
            stream.getvalue(),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    book = Workbook()
    sheet = book.active
    sheet.title = "执行记录"
    records = [["分工", "智能体", "任务成果"]]
    records.extend([[s["goal"], s["name"], s["output"]] for s in task["steps"]])
    sources = [records] + [content for kind, content in blocks(body) if kind == "table"]
    for i, rows in enumerate(sources):
        if i:
            sheet = book.create_sheet(f"成果表 {i}")
        sheet.freeze_panes = "A2"
        for r, row in enumerate(rows, 1):
            for c, value in enumerate(row, 1):
                cell = sheet.cell(r, c)
                cell.value = value
                cell.data_type = "s"
                if r == 1:
                    cell.font = Font(bold=True, color="FFFFFF")
                    cell.fill = PatternFill("solid", fgColor="374052")
                    sheet.column_dimensions[cell.column_letter].width = 32
        sheet.auto_filter.ref = sheet.dimensions
    book.save(stream)
    return stream.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

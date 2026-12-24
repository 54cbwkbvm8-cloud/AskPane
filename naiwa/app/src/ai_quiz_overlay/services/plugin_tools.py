"""Deterministic local helpers for Spreadsheet & Formula Helper and Citation Formatter plugins."""
from __future__ import annotations

import csv
import io
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

MAX_TABLE_FILE_BYTES = 10 * 1024 * 1024
MAX_SUMMARY_BYTES = 6_000


def _infer_column_type(values: list[str]) -> str:
    non_empty = [v.strip() for v in values if v.strip()]
    if not non_empty:
        return "empty"
    numeric = 0
    date_like = 0
    for item in non_empty[:50]:
        cleaned = item.replace(",", "").replace("%", "").replace("$", "").replace("¥", "")
        try:
            float(cleaned)
            numeric += 1
            continue
        except ValueError:
            pass
        if re.fullmatch(r"\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?", item):
            date_like += 1
    if numeric == len(non_empty[:50]):
        return "number"
    if date_like == len(non_empty[:50]):
        return "date"
    return "text"


def _read_xlsx_rows(path: Path, max_scan_rows: int = 500) -> tuple[str, list[list[str]]]:
    try:
        import openpyxl  # type: ignore

        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        try:
            sheet_name = wb.sheetnames[0] if wb.sheetnames else "Sheet1"
            ws = wb[sheet_name]
            rows: list[list[str]] = []
            for index, row in enumerate(ws.iter_rows(values_only=True)):
                if index >= max_scan_rows:
                    break
                rows.append(["" if cell is None else str(cell) for cell in row])
            return sheet_name, rows
        finally:
            wb.close()
    except ImportError:
        pass

    # Pure stdlib fallback for basic .xlsx archives when openpyxl is unavailable.
    with zipfile.ZipFile(path, "r") as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.iter():
                if si.tag.endswith("}si") or si.tag == "si":
                    parts = [el.text or "" for el in si.iter() if el.tag.endswith("}t") or el.tag == "t"]
                    shared.append("".join(parts))
        sheet_xml = next((n for n in sorted(zf.namelist()) if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")), None)
        if not sheet_xml:
            raise ValueError("no worksheet found")
        root = ET.fromstring(zf.read(sheet_xml))
        rows = []
        for row_el in root.iter():
            if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                continue
            if len(rows) >= max_scan_rows:
                break
            row_vals: list[str] = []
            for cell in row_el:
                if not (cell.tag.endswith("}c") or cell.tag == "c"):
                    continue
                ctype = cell.attrib.get("t", "")
                val_el = next((el for el in cell if el.tag.endswith("}v") or el.tag == "v"), None)
                text = val_el.text if val_el is not None and val_el.text is not None else ""
                if ctype == "s" and text.isdigit() and int(text) < len(shared):
                    text = shared[int(text)]
                row_vals.append(text)
            rows.append(row_vals)
        return "Sheet1", rows


def inspect_spreadsheet(
    *,
    path: str | None = None,
    csv_text: str | None = None,
    max_rows: int = 8,
    max_bytes: int = MAX_SUMMARY_BYTES,
) -> dict[str, object]:
    """Extract headers, inferred types, missing stats, and bounded sample rows from CSV/TSV/XLSX."""
    rows: list[list[str]]
    sheet = "CSV"
    kind = "csv"

    if path:
        file_path = Path(path)
        if not file_path.is_file():
            raise ValueError("file not found")
        if file_path.stat().st_size > MAX_TABLE_FILE_BYTES:
            raise ValueError("spreadsheet exceeds 10 MiB limit")
        suffix = file_path.suffix.lower()
        if suffix == ".xlsx":
            kind = "xlsx"
            sheet, rows = _read_xlsx_rows(file_path)
        elif suffix in (".csv", ".tsv", ".txt"):
            kind = "tsv" if suffix == ".tsv" else "csv"
            raw = file_path.read_text(encoding="utf-8-sig", errors="replace")
            delimiter = "\t" if suffix == ".tsv" else ","
            rows = list(csv.reader(io.StringIO(raw), delimiter=delimiter))
        else:
            raise ValueError("only .csv, .tsv, and .xlsx files are supported")
    elif isinstance(csv_text, str) and csv_text.strip():
        sample = csv_text[:2048]
        delimiter = "\t" if "\t" in sample and sample.count("\t") >= sample.count(",") else ","
        kind = "tsv" if delimiter == "\t" else "csv"
        rows = list(csv.reader(io.StringIO(csv_text.strip()), delimiter=delimiter))
    else:
        raise ValueError("path or csv_text required")

    rows = [r for r in rows if any(cell.strip() for cell in r)]
    if not rows:
        raise ValueError("spreadsheet is empty")

    headers = [cell.strip() or f"col_{idx + 1}" for idx, cell in enumerate(rows[0])][:40]
    data_rows = rows[1:]
    col_count = len(headers)
    columns = []
    for idx, header in enumerate(headers):
        col_values = [r[idx] if idx < len(r) else "" for r in data_rows]
        non_empty = sum(1 for v in col_values if v.strip())
        columns.append({
            "name": header[:80],
            "inferred_type": _infer_column_type(col_values),
            "non_empty": non_empty,
            "missing": len(data_rows) - non_empty,
        })

    sample_rows = [[(r[idx] if idx < len(r) else "")[:120] for idx in range(col_count)] for r in data_rows[:max_rows]]

    lines = [
        f"工作表/来源: {sheet} ({kind.upper()}) | 数据行数: {len(data_rows)} | 列数: {col_count}",
        "列结构:",
    ]
    for col in columns:
        lines.append(f"- {col['name']}: 类型={col['inferred_type']}, 非空={col['non_empty']}, 缺失={col['missing']}")
    if sample_rows:
        lines.append(f"前 {len(sample_rows)} 行采样:")
        lines.append(" | ".join(headers))
        for sample in sample_rows:
            lines.append(" | ".join(sample))
    summary = "\n".join(lines)
    encoded = summary.encode("utf-8")
    truncated = len(encoded) > max_bytes
    if truncated:
        summary = encoded[:max_bytes].decode("utf-8", errors="ignore").rstrip()

    return {
        "kind": kind,
        "sheet": sheet,
        "row_count": len(data_rows),
        "columns": columns,
        "sample_rows": sample_rows,
        "summary_text": summary,
        "truncated": truncated,
    }


def _parse_citation_fields(raw_text: str) -> dict[str, str]:
    text = raw_text.strip()
    fields: dict[str, str] = {}

    # 1. BibTeX input
    bib_match = re.search(r"@(\w+)\s*\{\s*([^,\s]+)\s*,", text)
    if bib_match:
        fields["entry_type"] = bib_match.group(1).lower()
        fields["cite_key"] = bib_match.group(2)
        for match in re.finditer(r"(\w+)\s*=\s*(?:\{([^{}]*)\}|\"([^\"]*)\"|([0-9]+))", text):
            val = (match.group(2) or match.group(3) or match.group(4) or "").strip()
            if val:
                fields[match.group(1).lower()] = val

    # 2. Key: Value lines (supports Chinese and English labels)
    label_map = {
        "title": "title", "标题": "title", "题目": "title", "篇名": "title",
        "author": "author", "authors": "author", "作者": "author",
        "year": "year", "年份": "year", "出版年": "year",
        "journal": "journal", "venue": "journal", "期刊": "journal", "会议": "journal", "来源": "journal",
        "publisher": "publisher", "出版社": "publisher",
        "volume": "volume", "卷": "volume",
        "number": "number", "issue": "number", "期": "number",
        "pages": "pages", "页码": "pages",
        "doi": "doi", "url": "url",
    }
    for line in text.splitlines():
        m = re.match(r"^\s*([A-Za-z\u4e00-\u9fff]+)\s*[:：]\s*(.+?)\s*$", line)
        if m:
            mapped = label_map.get(m.group(1).strip().lower())
            if mapped and mapped not in fields:
                fields[mapped] = m.group(2).strip()

    # 3. Extract DOI anywhere if present
    if "doi" not in fields:
        doi_match = re.search(r"\b(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)\b", text)
        if doi_match:
            fields["doi"] = doi_match.group(1).rstrip(".,;)")

    # 4. Fallback single-line Author (Year). Title. Journal.
    if "title" not in fields:
        m = re.match(r"^(.+?)\s*[\(（](\d{4})[\)）]\.?\s*(.+?)\.\s*(.+?)?\.?$", " ".join(text.split()))
        if m:
            fields.setdefault("author", m.group(1).strip())
            fields.setdefault("year", m.group(2).strip())
            fields.setdefault("title", m.group(3).strip())
            if m.group(4) and m.group(4).strip():
                fields.setdefault("journal", m.group(4).strip())

    return fields


def format_citation(raw_text: str, style: str = "bibtex") -> dict[str, object]:
    """Deterministically format references into BibTeX / APA / GB/T 7714 without fabricating missing fields."""
    if not isinstance(raw_text, str) or not raw_text.strip() or len(raw_text.encode("utf-8")) > 8192:
        raise ValueError("invalid citation input")
    norm_style = style.strip().lower()
    if norm_style not in ("bibtex", "apa", "gbt7714"):
        raise ValueError("style must be bibtex, apa, or gbt7714")

    fields = _parse_citation_fields(raw_text)
    required = ("author", "year", "title", "journal")
    missing = [name for name in required if not fields.get(name)]

    author = fields.get("author", "")
    year = fields.get("year", "")
    title = fields.get("title", "")
    journal = fields.get("journal") or fields.get("publisher", "")
    volume = fields.get("volume", "")
    number = fields.get("number", "")
    pages = fields.get("pages", "")
    doi = fields.get("doi", "")
    url = fields.get("url", "")

    if norm_style == "bibtex":
        first_token = re.sub(r"[^A-Za-z0-9]", "", (author.split(",")[0].split()[0] if author else "ref")).lower() or "ref"
        cite_key = fields.get("cite_key") or f"{first_token}{year or 'nd'}"
        entry_type = fields.get("entry_type") or ("article" if journal else "misc")
        body_lines = [f"@{entry_type}{{{cite_key},"]
        for key in ("author", "title", "journal", "publisher", "year", "volume", "number", "pages", "doi", "url"):
            if fields.get(key):
                body_lines.append(f"  {key} = {{{fields[key]}}},")
        body_lines.append("}")
        formatted = "\n".join(body_lines)
    elif norm_style == "apa":
        parts = []
        if author:
            parts.append(f"{author}.")
        if year:
            parts.append(f"({year}).")
        if title:
            parts.append(f"{title}.")
        if journal:
            vol_str = f", {volume}" if volume else ""
            num_str = f"({number})" if number else ""
            pg_str = f", {pages}" if pages else ""
            parts.append(f"*{journal}*{vol_str}{num_str}{pg_str}.")
        if doi:
            parts.append(f"https://doi.org/{doi}")
        elif url:
            parts.append(url)
        formatted = " ".join(parts) if parts else raw_text.strip()
    else:  # gbt7714
        parts = []
        if author:
            parts.append(f"{author}.")
        if title:
            parts.append(f"{title}[J]." if journal else f"{title}[Z].")
        venue_bits = []
        if journal:
            venue_bits.append(journal)
        if year:
            venue_bits.append(year)
        vol_issue = f"{volume}({number})" if volume and number else (volume or (f"({number})" if number else ""))
        if vol_issue:
            venue_bits.append(vol_issue)
        tail = ", ".join(venue_bits)
        if pages:
            tail = f"{tail}: {pages}" if tail else pages
        if tail:
            parts.append(f"{tail}.")
        if doi:
            parts.append(f"DOI:{doi}.")
        elif url:
            parts.append(url)
        formatted = " ".join(parts) if parts else raw_text.strip()

    return {
        "style": norm_style,
        "formatted": formatted,
        "fields": fields,
        "missing_fields": missing,
    }

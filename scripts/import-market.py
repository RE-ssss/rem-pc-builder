#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 trends_raw 里已下载的真实网页提取行情数据，生成 data/market.json。

数据源（全部为公开网页原始 HTML，脚本只做解析，不生成/推断任何历史数值）：
  - VRAMGlass 显卡指数与 DDR5 价格走势（vramglass.com）
  - 航业算力 ai.olbaba.com 价格指数 + 品类页型号统计均价
  - ComponentPrices 美元零售中位价曲线（GPU/SSD/主板/DDR5/DDR4）
  - gpuVRAM 京东/闲鱼/第三方报价快照表
  - 驱动之家显卡/CPU 天梯图（仅文本行序，原页没有分数）
  - B站 UP 主“李白-9”《闲鱼计算卡价格日报》视频标题中的挂牌样本量

用法：
  python scripts/import-market.py
  python scripts/import-market.py --raw ../trends_raw --out data/market.json
  python scripts/import-market.py --date 2026-12-17
"""
from __future__ import annotations

import argparse
import html as html_lib
import json
import re
import sys
from datetime import date, datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DEFAULT = ROOT.parent / "trends_raw"
OUT_DEFAULT = ROOT / "data" / "market.json"
TZ_CN = timezone(timedelta(hours=8))


def log(msg: str) -> None:
    print(msg, flush=True)


def read_text(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return path.read_text(encoding=enc)
        except UnicodeDecodeError:
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def strip_tags(fragment: str, br: str = " ") -> str:
    s = re.sub(r"<br\s*/?>", br, fragment, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html_lib.unescape(s).replace("\xa0", " ")
    return s


def clean_text(fragment: str) -> str:
    return re.sub(r"\s+", " ", strip_tags(fragment)).strip()


def clean_lines(fragment: str) -> str:
    """保留 <br> 换行，压掉其它多余空白。"""
    s = html_lib.unescape(strip_tags(fragment, br="\n")).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in s.splitlines()]
    return "\n".join([ln for ln in lines if ln])


def json_number(value):
    f = float(str(value).replace(",", ""))
    return int(f) if f.is_integer() else f


def find_json_scripts(text: str, attr: str) -> list:
    out = []
    for m in re.finditer(r"<script\b([^>]*)>(.*?)</script>", text, re.S | re.I):
        if attr not in m.group(1):
            continue
        body = m.group(2).strip()
        if not body:
            continue
        try:
            out.append(json.loads(body))
        except json.JSONDecodeError as exc:
            log(f"[warn] 跳过非 JSON 脚本块 ({attr}): {exc}")
    return out


# --------------------------------------------------------------------------
# VRAMGlass
# --------------------------------------------------------------------------
VRAM_INDEX_SERIES = [
    (
        "vramglass-gpu",
        "显卡大盘指数",
        "追踪持续在售显卡型号价格中位数的综合指数，基期 2026-09-04=100，6 小时粒度。"
        "指数不是货币价格；来源页注明按闲鱼、eBay、日亚在售报价中位数分市场计算。",
    ),
    (
        "vramglass-gpu-entry",
        "入门显卡指数",
        "VRAMGlass 入门档指数：追踪首次有效报价低于 CNY 6,000 的显卡型号（页面当前 21 款，占大盘权重 6.7%），"
        "基期 2026-09-04=100，6 小时粒度。指数不是货币价格。",
    ),
    (
        "vramglass-gpu-mid",
        "主力显卡指数",
        "VRAMGlass 主力档指数：追踪 CNY 6,000 至 <CNY 20,000 的显卡型号（页面当前 17 款，占大盘权重 19.2%），"
        "基期 2026-09-04=100，6 小时粒度。指数不是货币价格。",
    ),
    (
        "vramglass-gpu-flagship",
        "旗舰显卡指数",
        "VRAMGlass 旗舰档指数：追踪 CNY 20,000 及以上的显卡型号（页面当前 18 款，占大盘权重 74.1%），"
        "基期 2026-09-04=100，6 小时粒度。指数不是货币价格。",
    ),
]
VRAM_DDR5_SERIES = [
    (
        "vramglass-ddr5-6000-32g",
        "DDR5-6000 32GB 内存条价格",
        "VRAMGlass『DDR5-6000 32GB 价格走势』，CNY 报价，6 小时粒度（2026-09-11→2026-12-17）。"
        "价格取网页 data-price-points 的 m 字段（如 ¥2,682），已去掉 ¥ 与千分位逗号；u 字段为对应的美元值。",
    ),
    (
        "vramglass-ddr5-5600-32g",
        "DDR5-5600 32GB 内存条价格",
        "VRAMGlass『DDR5-5600 32GB 价格走势』，CNY 报价，6 小时粒度（2026-09-12→2026-12-17）。"
        "价格取网页 data-price-points 的 m 字段（如 ¥7,199），已去掉 ¥ 与千分位逗号；u 字段为对应的美元值。",
    ),
]


def import_vramglass(raw: Path, today: str) -> list:
    series = []

    text = read_text(raw / "vramglass_index.html")
    blocks = find_json_scripts(text, "data-price-points")
    if len(blocks) != len(VRAM_INDEX_SERIES):
        raise RuntimeError(f"vramglass_index.html 应有 {len(VRAM_INDEX_SERIES)} 条 data-price-points，实际 {len(blocks)}")
    for (sid, label, note), pts in zip(VRAM_INDEX_SERIES, blocks):
        points = []
        for p in pts:
            if p.get("m") is None or p.get("t") is None:
                raise RuntimeError(f"vramglass 点缺少 m/t: {p!r}")
            points.append([str(p["t"]), float(str(p["m"]).replace("¥", "").replace(",", "").strip())])
        series.append(
            {
                "id": sid,
                "category": "gpu",
                "label": label,
                "group": "VRAMGlass",
                "unit": "index",
                "base": {"date": "2026-09-04", "value": 100},
                "sourceId": "vramglass",
                "sourceUrl": "https://vramglass.com/zh/index",
                "note": note,
                "points": points,
            }
        )

    text = read_text(raw / "vramglass_ddr5.html")
    blocks = find_json_scripts(text, "data-price-points")
    if len(blocks) != len(VRAM_DDR5_SERIES):
        raise RuntimeError(f"vramglass_ddr5.html 应有 {len(VRAM_DDR5_SERIES)} 条 data-price-points，实际 {len(blocks)}")
    for (sid, label, note), pts in zip(VRAM_DDR5_SERIES, blocks):
        points = []
        for p in pts:
            if p.get("m") is None or p.get("t") is None:
                raise RuntimeError(f"vramglass DDR5 点缺少 m/t: {p!r}")
            points.append([str(p["t"]), float(str(p["m"]).replace("¥", "").replace(",", "").strip())])
        series.append(
            {
                "id": sid,
                "category": "ram",
                "label": label,
                "group": "VRAMGlass",
                "unit": "CNY",
                "sourceId": "vramglass-ddr5",
                "sourceUrl": "https://vramglass.com/zh/ddr5",
                "note": note,
                "points": points,
            }
        )
    return series


# --------------------------------------------------------------------------
# 航业算力指数
# --------------------------------------------------------------------------
OLBABA_INDEX_META = {
    "gpu": ("gpu", "显卡", "航业算力显卡价格指数，基期 2026-08-01=100，每日数据（2026-08-01→2026-12-17）；指数不是货币价格。"),
    "hdd": (
        "ssd",
        "机械硬盘",
        "航业算力机械硬盘价格指数，基期 2026-08-01=100，每日数据。为匹配本文件 category 枚举（无 hdd），"
        "硬件类别归入 ssd，label 与 note 保留 HDD 口径。",
    ),
    "ssd": ("ssd", "固态硬盘", "航业算力固态硬盘价格指数，基期 2026-08-01=100，每日数据。"),
    "ram": (
        "ram",
        "服务器内存",
        "航业算力服务器内存价格指数（页面未区分桌面与服务器内存，口径为服务器内存条），基期 2026-08-01=100，每日数据。",
    ),
    "cpu": ("cpu", "CPU处理器", "航业算力 CPU 处理器价格指数，基期 2026-08-01=100，每日数据。"),
}


def import_olbaba_indices(raw: Path) -> list:
    text = read_text(raw / "olbaba_indices.html")
    m = re.search(r'<script[^>]*\bid=["\']seriesData["\'][^>]*>(.*?)</script>', text, re.S)
    if not m:
        raise RuntimeError("olbaba_indices.html 未找到 id=seriesData 的脚本")
    data = json.loads(m.group(1))
    series = []
    for item in data:
        key = item.get("key")
        if key not in OLBABA_INDEX_META:
            log(f"[warn] olbaba 未知指数 key={key!r}，跳过")
            continue
        category, name, note = OLBABA_INDEX_META[key]
        pts = [[str(row[0]), float(row[1])] for row in item.get("history", []) if row and row[1] is not None]
        if not pts:
            log(f"[warn] olbaba 指数 {key} 无数据点，跳过")
            continue
        series.append(
            {
                "id": f"olbaba-{key}",
                "category": category,
                "label": f"{name}价格指数",
                "group": "航业算力 ai.olbaba.com",
                "unit": "index",
                "base": {"date": pts[0][0][:10], "value": pts[0][1]},
                "sourceId": "olbaba",
                "sourceUrl": "https://ai.olbaba.com/market/indices.html",
                "note": note,
                "points": pts,
            }
        )
    return series


# --------------------------------------------------------------------------
# ComponentPrices（USD 零售中位价）
# --------------------------------------------------------------------------
CP_SPECS = [
    {
        "files": ["cp_gpu_chart.html"],
        "id": "cp-gpu",
        "category": "gpu",
        "label": "GPU 零售中位价（USD/件）",
        "url": "https://componentprices.com/gpu/price-chart",
        "note": "ComponentPrices 每日“当日有观测产品的价格中位数”（页面原文 median，非平均价），单位 USD/件；"
        "value 为空的日期已跳过；已过滤 28 个无观测日期。",
    },
    {
        "files": ["cp_ssd_chart.html"],
        "id": "cp-ssd",
        "category": "ssd",
        "label": "SSD 零售中位价（USD/TB）",
        "url": "https://componentprices.com/ssd/price-chart",
        "note": "ComponentPrices SSD 每日零售中位价，单位 USD/TB（每 TB 单价，不是每块硬盘）；value 为空的日期跳过。",
    },
    {
        "files": ["probe_componentprices_com_motherboar.html"],
        "id": "cp-mb",
        "category": "mb",
        "label": "主板零售中位价（USD/件）",
        "url": "https://componentprices.com/motherboards/price-chart",
        "note": "ComponentPrices 主板每日零售中位价，单位 USD/件；value 为空的日期跳过。",
    },
    {
        "files": ["cp_ram_ddr5_chart2.html", "cp_ram_ddr5_chart.html"],
        "id": "cp-ddr5",
        "category": "ram",
        "label": "DDR5 零售中位价（USD/GB）",
        "url": "https://componentprices.com/ram/price-chart/ddr5",
        "note": "ComponentPrices DDR5 每日零售中位价，单位 USD/GB（每 GB 单价）；value 为空的日期跳过。"
        "优先读取 cp_ram_ddr5_chart2.html；旧的 cp_ram_ddr5_chart.html 为截断文件，脚本仅在无新版时回退。",
    },
    {
        "files": ["cp_ram_ddr4_chart.html", "probe_componentprices_com_ram_price_.html"],
        "id": "cp-ddr4",
        "category": "ram",
        "label": "DDR4 零售中位价（USD/GB）",
        "url": "https://componentprices.com/ram/price-chart/ddr4",
        "note": "ComponentPrices DDR4 每日零售中位价，单位 USD/GB（每 GB 单价）；value 为空的日期跳过。",
    },
    {
        "files": ["cp_cpu_chart.html"],
        "id": "cp-cpu",
        "category": "cpu",
        "label": "CPU 零售中位价（USD/件）",
        "url": "https://componentprices.com/cpu/price-chart",
        "note": "ComponentPrices CPU 每日零售中位价（页面原文 median，非平均价），单位 USD/件；"
        "数据为 2026-08-03→2026-12-17 的 137 条记录，其中 28 个无观测日期（value 为空）已跳过，保留 109 个有效点。",
    },
]


def import_componentprices(raw: Path) -> list:
    series = []
    for spec in CP_SPECS:
        path = None
        for name in spec["files"]:
            p = raw / name
            if p.exists() and p.stat().st_size > 0:
                path = p
                break
        if path is None:
            raise FileNotFoundError(f"ComponentPrices 缺少文件: {spec['files']}")
        text = read_text(path)
        blocks = find_json_scripts(text, "data-history-values")
        if not blocks:
            raise RuntimeError(f"{path.name} 未找到 data-history-values")
        rows = blocks[0]
        points = []
        for row in rows:
            value = row.get("value")
            if value is None or value == "" or value == 0:
                continue
            points.append([str(row["date"]), float(value)])
        points.sort(key=lambda x: x[0])
        if not points:
            raise RuntimeError(f"{path.name} 没有有效数据点")
        series.append(
            {
                "id": spec["id"],
                "category": spec["category"],
                "label": spec["label"],
                "group": "ComponentPrices",
                "unit": "USD",
                "sourceId": "componentprices",
                "sourceUrl": spec["url"],
                "note": spec["note"],
                "points": points,
            }
        )
        log(f"[info] {spec['id']} 使用 {path.name}：{len(points)} 个有效点")
    return series


# --------------------------------------------------------------------------
# gpuVRAM 闲鱼/京东/第三方报价表
# --------------------------------------------------------------------------
GPUVARM_TABLE_META = {
    "gpu": {
        "title": "显卡行情（京东全新 / 闲鱼二手 / 第三方）",
        "columns": ["显卡", "显存", "京东全新", "闲鱼二手", "第三方参考", "备注/快照"],
    },
    "ram": {
        "title": "内存行情（京东全新 / 闲鱼二手 / 第三方）",
        "columns": ["内存", "京东全新", "闲鱼二手", "第三方参考", "备注/快照"],
    },
    "cpu": {
        "title": "CPU行情（京东全新 / 闲鱼二手 / 第三方）",
        "columns": ["CPU", "京东全新", "闲鱼二手", "第三方参考", "备注/快照"],
    },
}
CNY_NUM_RE = re.compile(r"\d[\d,]*(?:\.\d+)?")


def parse_price_cell(raw_inner: str | None):
    """返回 (price_obj|None, 文本, [warn...])；price_obj={low,high,text}。"""
    if raw_inner is None:
        return None, "—", []
    warns = [clean_text(w) for w in re.findall(r'<span[^>]*class="[^"]*price-warn[^"]*"[^>]*>(.*?)</span>', raw_inner, re.S)]
    cleaned = re.sub(r'<span[^>]*class="[^"]*price-warn[^"]*"[^>]*>.*?</span>', "", raw_inner, flags=re.S)
    text = clean_text(cleaned)
    if text in ("", "—", "-", "–"):
        return None, "—", warns
    nums = CNY_NUM_RE.findall(text)
    if not nums:
        log(f"[warn] 无法解析价格文本: {text!r}")
        return None, text, warns
    low = json_number(nums[0].replace(",", ""))
    high = json_number(nums[1].replace(",", "")) if len(nums) > 1 else low
    return {"low": low, "high": high, "text": text}, text, warns


def resolve_md(md_text: str, reference: date) -> str | None:
    m = re.search(r"(\d{1,2})-(\d{1,2})", md_text)
    if not m:
        return None
    month, day = int(m.group(1)), int(m.group(2))
    year = reference.year
    if month - reference.month > 6:
        year -= 1
    elif reference.month - month > 6:
        year += 1
    return date(year, month, day).isoformat()


def parse_gpuvram_table(table_html: str, kind: str, reference: date) -> tuple[list, list]:
    meta = GPUVARM_TABLE_META[kind]
    rows = []
    cells_seen = []
    trs = re.findall(r"<tr[^>]*>(.*?)</tr>", table_html, re.S)
    for tr in trs[1:]:
        cells = re.findall(r"<td\b([^>]*)>(.*?)</td>", tr, re.S)
        if not cells:
            continue
        by = {}
        for attrs, inner in cells:
            cls = re.search(r'class="([^"]*)"', attrs)
            for token in (cls.group(1).split() if cls else []):
                if token.startswith("td-"):
                    by[token[3:]] = inner
        if "name" not in by:
            continue

        name_inner = by["name"]
        tier = re.search(r'<span[^>]*class="[^"]*cpu-tier[^"]*"[^>]*>(.*?)</span>', name_inner, re.S)
        name_clean_inner = re.sub(
            r'<span[^>]*class="[^"]*cpu-tier[^"]*"[^>]*>.*?</span>', "", name_inner, flags=re.S
        )
        name = clean_text(name_clean_inner)
        tier_text = clean_text(tier.group(1)) if tier else ""

        jd, jd_text, jd_warn = parse_price_cell(by.get("jd"))
        xy, xy_text, xy_warn = parse_price_cell(by.get("xy"))
        tp, tp_text, tp_warn = parse_price_cell(by.get("tp"))

        note_html = by.get("note", "")
        note_date_m = re.search(r"note-date[^>]*>(.*?)</span>", note_html, re.S)
        snapshot = resolve_md(clean_text(note_date_m.group(1)), reference) if note_date_m else None
        note_text = clean_text(note_html)
        note_parts = []
        if tier_text:
            note_parts.append(tier_text)
        for w in (jd_warn + xy_warn + tp_warn):
            if w:
                note_parts.append(w)
        note = "；".join(note_parts)

        vram_text = clean_text(by.get("vram", "")) if kind == "gpu" else ""
        if kind == "gpu":
            cells_out = [name, vram_text, jd_text, xy_text, tp_text, note_text]
        else:
            cells_out = [name, jd_text, xy_text, tp_text, note_text]
        row = {
            "name": name,
            "cells": cells_out,
            "jd": jd,
            "xianyu": xy,
            "third": tp,
            "note": note,
            "snapshotDate": snapshot,
        }
        if kind == "gpu":
            row["vram"] = vram_text
        rows.append(row)
        cells_seen.append(len(cells_out))
    if cells_seen and min(cells_seen) != max(cells_seen):
        log(f"[warn] gpuvram {kind} 行单元格数不一致: {sorted(set(cells_seen))}")
    return rows, meta["columns"]


def import_gpuvram(raw: Path) -> dict:
    path = raw / "gpuvram_price2.html"
    if not path.exists():
        path = raw / "gpuvram_price.html"
    text = read_text(path)
    m = re.search(r"(\d+)\s*条快照\s*·\s*截至\s*(\d{4}-\d{2}-\d{2})", text)
    if m:
        snapshot_count = int(m.group(1))
        as_of = m.group(2)
    else:
        snapshot_count = None
        m2 = re.search(r"共\s*(\d+)\s*条快照[，,]\s*截至\s*(\d{4}-\d{2}-\d{2})", text)
        snapshot_count = int(m2.group(1)) if m2 else None
        as_of = m2.group(2) if m2 else date.today().isoformat()
        log(f"[warn] 未在 gpuvram 页面找到快照头，回退 asOf={as_of}")
    reference = date.fromisoformat(as_of)

    tables = re.findall(r"<table[^>]*>.*?</table>", text, re.S)
    if len(tables) != 3:
        raise RuntimeError(f"gpuvram 页面应有 3 个表格，实际 {len(tables)}")
    out_tables = []
    for kind, tbl in zip(["gpu", "ram", "cpu"], tables):
        head = re.search(r"<tr[^>]*>(.*?)</tr>", tbl, re.S)
        head_text = clean_text(head.group(1)) if head else ""
        if kind == "gpu" and "显卡" not in head_text:
            raise RuntimeError(f"gpuvram 第 1 表不是显卡表: {head_text!r}")
        if kind == "ram" and "内存" not in head_text:
            raise RuntimeError(f"gpuvram 第 2 表不是内存表: {head_text!r}")
        if kind == "cpu" and "CPU" not in head_text.upper():
            raise RuntimeError(f"gpuvram 第 3 表不是 CPU 表: {head_text!r}")
        rows, columns = parse_gpuvram_table(tbl, kind, reference)
        out_tables.append(
            {
                "kind": kind,
                "title": GPUVARM_TABLE_META[kind]["title"],
                "columns": columns,
                "rows": rows,
            }
        )

    result = {
        "sourceId": "gpuvram",
        "sourceUrl": "https://gpuvram.cloud/price/",
        "asOf": as_of,
        "note": (
            f"gpuVRAM 页面『京东报价 vs 闲鱼报价』逐行报价表（页面标注共 {snapshot_count} 条快照，截至 {as_of}）；"
            "京东全新、闲鱼二手、第三方参考均为页面展示的报价区间/单值，保留原始 text；"
            "闲鱼区间是真实二手挂牌样本报价，不是成交价。每行最新快照日期见 snapshotDate（null 表示原页为“—”）；"
            "价格单元格中的「⚠ N 天前快照」提示保留在 note。"
            "未找到公开的闲鱼历史成交价序列，本页不编造历史价格曲线。"
        ),
        "tables": out_tables,
    }
    if snapshot_count is not None:
        result["snapshotCount"] = snapshot_count
    result["activity"] = import_xianyu_activity(raw, reference)
    return result


# --------------------------------------------------------------------------
# B站 UP 主 李白-9：视频标题中的每日挂牌样本量
# --------------------------------------------------------------------------
BILI_UID = 32509731
BILI_SEASON_ID = 9555357
BILI_SPACE_URL = "https://space.bilibili.com/32509731/video"
BILI_SEASON_URL = f"https://space.bilibili.com/{BILI_UID}/lists/{BILI_SEASON_ID}?type=season"
BILI_COUNT_RE = re.compile(r"(\d{1,5})\s*条\s*(?:今日挂牌|今日有效挂牌|在售|今早实采|挂牌|硬件实采)")


def parse_bili_episodes(text: str) -> list:
    marker = "__INITIAL_STATE__="
    idx = text.find(marker)
    if idx < 0:
        return []
    try:
        state, _ = json.JSONDecoder().raw_decode(text[idx + len(marker):])
    except json.JSONDecodeError as exc:
        log(f"[warn] B站 __INITIAL_STATE__ 解析失败: {exc}")
        return []
    episodes = []
    for section in (state.get("sectionsInfo") or {}).get("sections") or []:
        for ep in section.get("episodes") or []:
            ep = dict(ep)
            ep.setdefault("_section_title", section.get("title", ""))
            episodes.append(ep)
    if not episodes:
        for ep in state.get("related") or []:
            episodes.append(dict(ep))
    return episodes


def bili_episode_fields(ep: dict):
    arc = ep.get("arc") or ep
    title = arc.get("title") or ep.get("title") or ""
    bvid = ep.get("bvid") or arc.get("bvid") or ""
    pubdate = arc.get("pubdate") or ep.get("pubdate") or ep.get("ctime")
    return title, bvid, pubdate


def bili_report_date(title: str, pub_dt: datetime | None, fallback_year: int) -> date | None:
    m = re.search(r"(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})", title)
    if m:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.search(r"(\d{1,2})\s*月\s*(\d{1,2})\s*日", title)
    month = day = None
    if m:
        month, day = int(m.group(1)), int(m.group(2))
    else:
        m = re.search(r"(?<!\d)(\d{1,2})\.(\d{1,2})(?=\s*(?:闲鱼|二手|行情))", title)
        if m:
            month, day = int(m.group(1)), int(m.group(2))
    if month is None:
        return pub_dt.date() if pub_dt else None
    year = pub_dt.year if pub_dt else fallback_year
    if pub_dt:
        if month - pub_dt.month > 6:
            year -= 1
        elif pub_dt.month - month > 6:
            year += 1
    try:
        return date(year, month, day)
    except ValueError:
        return None


def import_xianyu_activity(raw: Path, reference: date) -> dict:
    base = {
        "label": "闲鱼二手硬件日报·样本量（挂牌条数）",
        "sourceUrl": BILI_SEASON_URL,
        "spaceUrl": BILI_SPACE_URL,
        "note": "",
        "points": [],
        "videos": [],
    }
    path = raw / "bili_xianyu.html"
    if not path.exists():
        base["note"] = "未找到 bili_xianyu.html；未抓取到公开的闲鱼历史挂牌样本量，本页不编造。"
        return base
    text = read_text(path)
    eps = parse_bili_episodes(text)
    if not eps:
        base["note"] = "B站页面未解析到合集/视频数据；未抓取到公开的闲鱼历史挂牌样本量，本页不编造。"
        return base

    picked: dict[str, dict] = {}
    all_dates = set()
    for ep in eps:
        title, bvid, pubdate = bili_episode_fields(ep)
        title = re.sub(r"\s+", " ", title).strip()
        if not title:
            continue
        pub_dt = datetime.fromtimestamp(pubdate, TZ_CN) if pubdate else None
        report_date = bili_report_date(title, pub_dt, reference.year)
        if report_date is None:
            continue
        all_dates.add(report_date.isoformat())
        m = BILI_COUNT_RE.search(title)
        if not m:
            continue
        count = int(m.group(1))
        score = 0
        if title.startswith("闲鱼二手硬件行情"):
            score += 4
        if re.search(r"\d{1,2}\s*月\s*\d{1,2}\s*日", title):
            score += 2
        if "今日挂牌" in title or "在售" in title:
            score += 1
        candidate = {
            "date": report_date.isoformat(),
            "count": count,
            "title": title,
            "bvid": bvid,
            "url": f"https://www.bilibili.com/video/{bvid}" if bvid else "",
            "publishedAt": (
                datetime.fromtimestamp(pubdate, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if pubdate else None
            ),
            "score": score,
        }
        old = picked.get(candidate["date"])
        if old is None or candidate["score"] > old["score"]:
            picked[candidate["date"]] = candidate

    videos = sorted(picked.values(), key=lambda v: v["date"])
    for v in videos:
        v.pop("score", None)
    base["points"] = [[v["date"], v["count"]] for v in videos]
    base["videos"] = videos
    missing = sorted(d for d in all_dates if d not in picked)
    missing_text = ""
    if missing:
        missing_text = f"；合集内另有 {len(missing)} 个日期标题未写条数（如 {', '.join(missing[:3])} 等），同样不纳入、不插值"
    base["note"] = (
        "来自 B站 UP 主『李白-9』（UID 32509731）《闲鱼计算卡价格日报》合集（season 9555357）的视频标题自报数；"
        "仅收录标题明确写出“条在售/条今日挂牌/条今早实采/条挂牌”等挂牌样本量的日期"
        f"{missing_text}。该序列是 UP 主自报的挂牌条数，不是成交价，也不是平台全量数据；"
        "未找到公开的闲鱼历史成交价序列，本页不编造。"
    )
    return base


# --------------------------------------------------------------------------
# 驱动之家天梯图（只有行序，没有分数）
# --------------------------------------------------------------------------
MYDRIVERS_BOARDS = [
    {
        "file": "mydrivers_gpu.html",
        "id": "mydrivers-gpu",
        "category": "gpu",
        "title": "显卡性能天梯图",
        "url": "https://www.mydrivers.com/zhuanti/tianti/gpu/",
    },
    {
        "file": "mydrivers_cpu.html",
        "id": "mydrivers-cpu",
        "category": "cpu",
        "title": "CPU性能天梯图",
        "url": "https://www.mydrivers.com/zhuanti/tianti/cpu/",
    },
]


def import_ladders(raw: Path) -> list:
    boards = []
    for spec in MYDRIVERS_BOARDS:
        path = raw / spec["file"]
        if not path.exists():
            log(f"[warn] 缺少 {spec['file']}，跳过天梯图")
            continue
        text = read_text(path)
        tables = list(re.finditer(r"<table[^>]*>(.*?)</table>", text, re.S))
        if len(tables) < 2:
            log(f"[warn] {spec['file']} 未找到天梯表格，跳过")
            continue
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", tables[1].group(1), re.S)
        tiers = []
        for tr in rows[2:]:
            models = []
            for a in re.findall(r"<a[^>]*>(.*?)</a>", tr, re.S):
                name = clean_text(a)
                if name and name not in models:
                    models.append(name)
            if models:
                tiers.append({"tier": len(tiers) + 1, "models": models})
        upd = re.search(r"更新日期[：:]\s*(20\d{2})年(\d{1,2})月", text)
        boards.append(
            {
                "id": spec["id"],
                "category": spec["category"],
                "title": spec["title"],
                "sourceId": "mydrivers",
                "sourceUrl": spec["url"],
                "updated": f"{upd.group(1)}-{int(upd.group(2)):02d}" if upd else None,
                "note": (
                    "驱动之家天梯图文本表格：按原表自上而下的行序整理为 tier（1=最高档位，行越靠前性能越高），"
                    "同一行多个型号并列；原页未给出任何数值分数，故不打分、不换算比例。"
                ),
                "tiers": tiers,
            }
        )
    return boards


# --------------------------------------------------------------------------
# 航业算力品类页：型号统计均价 Top 200（作为价格榜，不是性能分）
# --------------------------------------------------------------------------
OLBABA_MODEL_SPECS = [
    ("olbaba_gpu.html", "gpu", "显卡", "https://ai.olbaba.com/market/gpu.html"),
    ("olbaba_cpu.html", "cpu", "CPU", "https://ai.olbaba.com/market/cpu.html"),
    ("olbaba_ram.html", "ram", "服务器内存", "https://ai.olbaba.com/market/ram.html"),
    ("olbaba_ssd.html", "ssd", "固态硬盘", "https://ai.olbaba.com/market/ssd.html"),
]


def import_model_prices(raw: Path) -> list:
    out = []
    for filename, category, name, url in OLBABA_MODEL_SPECS:
        path = raw / filename
        if not path.exists():
            log(f"[warn] 缺少 {filename}，跳过型号均价列表")
            continue
        text = read_text(path)
        stat = re.search(r"最近统计日\s*(\d{4}-\d{2}-\d{2})", text)
        stat_date = stat.group(1) if stat else None
        table_m = re.search(r"<table[^>]*>(.*?)</table>", text, re.S)
        if not table_m:
            log(f"[warn] {filename} 未找到表格，跳过")
            continue
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", table_m.group(1), re.S)
        items = []
        for tr in rows[1:]:
            cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)
            if len(cells) < 3:
                continue
            model_name = clean_text(cells[0])
            price_text = clean_text(cells[1])
            count_text = clean_text(cells[2])
            nums = CNY_NUM_RE.findall(price_text)
            if not model_name or not nums:
                continue
            price = json_number(nums[0].replace(",", ""))
            try:
                count = int(re.sub(r"[^\d]", "", count_text) or "0")
            except ValueError:
                count = 0
            items.append({"rank": len(items) + 1, "name": model_name, "price": price, "count": count})
        out.append(
            {
                "id": f"olbaba-{category}-models",
                "category": category,
                "title": f"{name}型号统计日均价（Top 200）",
                "sourceId": "olbaba",
                "sourceUrl": url,
                "statDate": stat_date,
                "unit": "CNY",
                "note": (
                    f"航业算力品类页“型号统计均价和报价数”的 Top 200 列表（页面最近统计日 {stat_date}）；"
                    "按页面原顺序保留 rank，price 为车型/型号统计日均价 CNY，count 为页面统计日报价数。"
                    "这是报价价格榜，不是性能天梯；未提供任何性能分数。"
                ),
                "rows": items,
            }
        )
    return out


# --------------------------------------------------------------------------
# 汇总与自检
# --------------------------------------------------------------------------
def build_sources(today: str) -> list:
    return [
        {
            "id": "vramglass",
            "name": "VRAMGlass",
            "url": "https://vramglass.com/zh/index",
            "accessedAt": today,
            "note": "显卡大盘与入门/主力/旗舰分档指数；基期 2026-09-04=100，6 小时粒度，2026-09-04→2026-12-17。",
        },
        {
            "id": "vramglass-ddr5",
            "name": "VRAMGlass · DDR5 内存",
            "url": "https://vramglass.com/zh/ddr5",
            "accessedAt": today,
            "note": "DDR5-6000 32GB、DDR5-5600 32GB 价格走势（CNY），6 小时粒度，2026-09-11→2026-12-17。",
        },
        {
            "id": "olbaba",
            "name": "航业算力 ai.olbaba.com",
            "url": "https://ai.olbaba.com/market/indices.html",
            "accessedAt": today,
            "note": "显卡/机械硬盘/固态硬盘/服务器内存/CPU 五条指数（基期 2026-08-01=100，每日）；HDD 为匹配 category 归入 ssd。",
        },
        {
            "id": "componentprices",
            "name": "ComponentPrices",
            "url": "https://componentprices.com/",
            "accessedAt": today,
            "note": "CPU、GPU、SSD、主板、DDR5、DDR4 美元零售中位价曲线（每日；无观测日期跳过；SSD 为 USD/TB、内存为 USD/GB）。",
        },
        {
            "id": "gpuvram",
            "name": "gpuVRAM",
            "url": "https://gpuvram.cloud/price/",
            "accessedAt": today,
            "note": "显卡/内存/CPU 京东全新、闲鱼二手、第三方报价表；356 条快照，截至 2026-12-12。",
        },
        {
            "id": "mydrivers",
            "name": "驱动之家 天梯图",
            "url": "https://www.mydrivers.com/zhuanti/tianti/gpu/",
            "accessedAt": today,
            "note": "显卡与 CPU 性能天梯图（2026 年 12 月更新，文本表格；原表无数值分数，按行序排列）。",
        },
        {
            "id": "bilibili-xianyu",
            "name": "哔哩哔哩 · 李白-9",
            "url": BILI_SEASON_URL,
            "accessedAt": today,
            "note": "《闲鱼计算卡价格日报》合集视频标题自报的每日挂牌样本量（挂牌条数），不是成交价。",
        },
    ]


def self_check(result: dict, out_path: Path) -> None:
    log("\n=== 自检：series ===")
    for s in result["series"]:
        pts = s["points"]
        first = pts[0][1] if pts else None
        last = pts[-1][1] if pts else None
        log(
            f"{s['id']:<26} category={s['category']:<3} points={len(pts):<4} "
            f"first={first} last={last} unit={s['unit']} label={s['label']}"
        )
    x = result["xianyu"]
    log("\n=== 自检：xianyu ===")
    for t in x["tables"]:
        log(f"table kind={t['kind']:<3} rows={len(t['rows'])} title={t['title']}")
    act = x["activity"]
    log(
        f"activity points={len(act.get('points', []))} "
        f"first={act['points'][0] if act.get('points') else None} "
        f"last={act['points'][-1] if act.get('points') else None}"
    )
    log(f"ladder boards={len(result.get('ladder', {}).get('boards', []))} "
        f"tiers={[len(b['tiers']) for b in result.get('ladder', {}).get('boards', [])]}")
    log(f"modelPrices tables={len(result.get('modelPrices', []))} "
        f"rows={[len(t['rows']) for t in result.get('modelPrices', [])]}")

    # 真实解析一遍落盘文件，确认 JSON 可读且大小合理
    size = out_path.stat().st_size
    with out_path.open(encoding="utf-8") as fh:
        reloaded = json.load(fh)
    log(
        f"\n=== 自检：文件 ===\n{out_path}\nsize={size} bytes ({size / 1024:.1f} KiB), "
        f"json.load OK, top-level keys={list(reloaded.keys())}"
    )
    if size >= 2 * 1024 * 1024:
        log("[warn] 文件超过 2MB 限制")
    else:
        log("size < 2MB: OK")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="从 trends_raw 的真实网页 HTML 生成 data/market.json")
    parser.add_argument("--raw", default=str(RAW_DEFAULT), help="原始 HTML 目录（默认 ../trends_raw）")
    parser.add_argument("--out", default=str(OUT_DEFAULT), help="输出 JSON（默认 data/market.json）")
    parser.add_argument("--date", default=None, help="数据访问日期 YYYY-MM-DD（默认今天）")
    args = parser.parse_args(argv)

    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    today = args.date or date.today().isoformat()
    raw = Path(args.raw).resolve()
    out_path = Path(args.out).resolve()
    log(f"[info] raw={raw}")
    log(f"[info] out={out_path}")
    log(f"[info] date={today}")

    series = []
    series += import_vramglass(raw, today)
    series += import_olbaba_indices(raw)
    series += import_componentprices(raw)

    xianyu = import_gpuvram(raw)
    ladders = import_ladders(raw)
    model_prices = import_model_prices(raw)

    result = {
        "meta": {
            "generatedAt": today,
            "note": (
                "全部数据来自公开网页的真实抓取（原始 HTML 保存在 ../trends_raw，抓取日期 "
                f"{today}）；未编造或推断任何历史曲线/成交价。series 为各来源公开指数或报价曲线；"
                "xianyu 为 gpuVRAM 页面逐行报价快照（闲鱼区间为真实二手挂牌样本报价，不是成交价）；"
                "ladder 为驱动之家天梯图文本行序（原页无数值分数）；"
                "modelPrices 为航业算力品类页型号统计均价榜（价格榜，非性能分）。"
                "ComponentPrices 无观测值的日期已跳过，未插值。"
            ),
            "sources": build_sources(today),
        },
        "series": series,
        "xianyu": xianyu,
        "ladder": {
            "note": (
                "天梯图按驱动之家原表自上而下顺序排列，仅表示相对性能档位，原页未给出数值分数；"
                "同一行多个型号并列。请勿把行号当成分数使用。"
            ),
            "boards": ladders,
        },
        "modelPrices": model_prices,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    self_check(result, out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

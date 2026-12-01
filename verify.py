#!/usr/bin/env python3
"""Headless Chrome WebGL 2 end-to-end verification for Research Atlas."""

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ATLAS_DIR = os.path.dirname(os.path.abspath(__file__))


def find_chrome(explicit_path=None):
    candidates = [
        explicit_path,
        os.environ.get("CHROME_BIN"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        shutil.which("chrome"),
        shutil.which("google-chrome"),
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    raise FileNotFoundError("Chrome binary not found; pass --chrome or set CHROME_BIN.")


def extract_bracket_slice(text, open_idx):
    depth = 0
    in_str = False
    quote_ch = None
    escaped = False
    for idx in range(open_idx, len(text)):
        ch = text[idx]
        if in_str:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == quote_ch:
                in_str = False
            continue
        if ch in ("'", '"'):
            in_str = True
            quote_ch = ch
        elif ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                return text[open_idx + 1 : idx]
    return ""


def parse_seed_data(data_path):
    with open(data_path, "r", encoding="utf-8") as f:
        text = f.read()
    people_start = text.index("people:")
    papers_start = text.index("papers:")
    people_block = text[people_start:papers_start]
    papers_block = text[papers_start:]

    people = re.findall(r"\{id:'([^']+)',\s*name:'([^']+)'", people_block)
    headers = list(re.finditer(r"id:'([^']+)',\s*short:'([^']+)'", papers_block))
    papers = []
    for idx, m in enumerate(headers):
        pid = m.group(1)
        short = m.group(2)
        end = headers[idx + 1].start() if idx + 1 < len(headers) else len(papers_block)
        chunk = papers_block[m.start():end]
        ym = re.search(r"\byear\s*:\s*(\d{4})", chunk)
        year = int(ym.group(1)) if ym else 2025
        mm = re.search(r"members\s*:\s*\[", chunk)
        members_body = extract_bracket_slice(chunk, mm.end() - 1) if mm else ""
        members = re.findall(r"\{id:'([^']+)'", members_body)
        papers.append({"id": pid, "short": short, "year": year, "members": members})

    year_counts = Counter(p["year"] for p in papers)
    badges = [f"{y} · {year_counts[y]} 篇" for y in sorted(year_counts)]
    return people, papers, badges


def make_probe_html(index_html, tmp_dir, name, pre_js="", post_js=""):
    base_uri = Path(ATLAS_DIR).as_uri().rstrip("/") + "/"
    html = index_html.replace(
        "<head>",
        f"""<head>
  <base href="{base_uri}">
  <script>
    window.__qaErrors = [];
    window.addEventListener('error', e => window.__qaErrors.push('ERR: ' + e.message));
    window.addEventListener('unhandledrejection', e => window.__qaErrors.push('REJ: ' + String(e.reason)));
    try {{ {pre_js} }} catch {{}}
    (() => {{
      const origPush = history.pushState.bind(history);
      const origRep = history.replaceState.bind(history);
      const fix = u => (typeof u === 'string' && u.startsWith('#') ? location.href.split('#')[0] + u : u);
      history.pushState = (s, t, u) => origPush(s, t, fix(u));
      history.replaceState = (s, t, u) => origRep(s, t, fix(u));
    }})();
  </script>""",
        1,
    )
    if post_js:
        script = f"""
<script>
window.addEventListener('load', () => {{
  setTimeout(async () => {{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    try {{ {post_js} }} catch (err) {{ window.__qaErrors.push('THROW: ' + (err && err.stack ? err.stack : String(err))); }}
    const pre = document.createElement('pre');
    pre.id = 'qa-json';
    pre.style.display = 'none';
    pre.textContent = JSON.stringify({{ result: window.__qaResult || null, errors: window.__qaErrors }});
    document.body.appendChild(pre);
  }}, 500);
}});
</script>
"""
        html = html.replace("</body>", script + "\n</body>", 1)
    probe_path = os.path.join(tmp_dir, f"probe_{name}.html")
    with open(probe_path, "w", encoding="utf-8") as f:
        f.write(html)
    return Path(probe_path).as_uri()


def run_chrome(chrome_bin, url, screenshot=None, dump_dom=False, budget=6500):
    args = [
        chrome_bin,
        "--headless=new",
        "--no-sandbox",
        "--ignore-gpu-blocklist",
        "--run-all-compositor-stages-before-draw",
        "--window-size=1440,920",
        "--allow-file-access-from-files",
        f"--virtual-time-budget={budget}",
        "--enable-webgl",
        "--enable-unsafe-swiftshader",
    ]
    if screenshot:
        args.append(f"--screenshot={screenshot}")
    if dump_dom:
        args.append("--dump-dom")
    args.append(url)
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)


def extract_qa(dom_text):
    m = re.search(r'<pre id="qa-json"[^>]*>(.*?)</pre>', dom_text, re.S)
    if not m:
        return None
    raw = m.group(1).replace("&quot;", '"').replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return json.loads(raw)


def main():
    parser = argparse.ArgumentParser(description="Verify Research Atlas in Headless Chrome (WebGL 2).")
    parser.add_argument("--paper", action="append", default=[], help="Paper ID(s) to verify star systems for.")
    parser.add_argument("--all-papers", action="store_true", help="Verify every paper star system in data.js.")
    parser.add_argument("--screenshots", action="store_true", help="Capture screenshots for overview + tested papers.")
    parser.add_argument("--out-dir", default=os.path.join(ATLAS_DIR, "qa-out"), help="Directory for captured screenshots.")
    parser.add_argument("--chrome", default=None, help="Explicit path to chrome executable.")
    args = parser.parse_args()

    chrome_bin = find_chrome(args.chrome)
    index_path = os.path.join(ATLAS_DIR, "index.html")
    data_path = os.path.join(ATLAS_DIR, "data.js")

    with open(index_path, "r", encoding="utf-8") as f:
        index_html = f.read()

    people, papers, expected_badges = parse_seed_data(data_path)
    paper_by_id = {p["id"]: p for p in papers}
    expected_paper_count = len(papers)
    expected_people_count = len(people)

    if args.all_papers:
        target_ids = [p["id"] for p in papers]
    elif args.paper:
        target_ids = args.paper
    else:
        target_ids = [p["id"] for p in papers[-2:]]

    for pid in target_ids:
        if pid not in paper_by_id:
            raise ValueError(f"Unknown paper id: {pid}")

    if args.screenshots:
        os.makedirs(args.out_dir, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp_dir:
        # 1. Overview Time Tower WebGL 2 + Library QA
        ov_url = make_probe_html(
            index_html,
            tmp_dir,
            "overview",
            pre_js="localStorage.setItem('research-atlas.layout','tower'); localStorage.setItem('research-atlas.sky','nebula');",
            post_js="""
await sleep(850);
const g = document.getElementById('galaxy');
const glErr = g.querySelector('.galaxy-gl-canvas')?.getContext('webgl2')?.getError();
const badges = [...g.querySelectorAll('.guide-year.is-tower')].filter(b => !b.hidden).map(b => b.textContent);
const stars = [...g.querySelectorAll('.galaxy-node.paper-star')].filter(b => !b.hidden).map(b => b.dataset.paper);
const paperEdgesCount = g.querySelectorAll('.paper-edge').length;
const metricsText = (document.getElementById('metrics')?.textContent || '').replace(/\\s+/g, ' ').trim();
location.hash = '#library';
await sleep(250);
const libCount = document.getElementById('library-count')?.textContent || '';
window.__qaResult = {
  renderer: g.dataset.renderer,
  glErr,
  layout: g.dataset.layout,
  badges,
  starsCount: stars.length,
  paperEdgesCount,
  metricsText,
  libCount
};
""",
        )
        ov = extract_qa(run_chrome(chrome_bin, ov_url, dump_dom=True).stdout)
        print("OVERVIEW QA:", json.dumps(ov, ensure_ascii=False))
        assert ov and len(ov["errors"]) == 0, ov
        r = ov["result"]
        assert r["renderer"] == "webgl2" and r["glErr"] == 0 and r["layout"] == "tower", r
        assert r["starsCount"] == expected_paper_count, r
        assert str(expected_paper_count) in r["metricsText"] and str(expected_people_count) in r["metricsText"], r
        assert r["badges"] == expected_badges, (r["badges"], expected_badges)
        assert r["libCount"] == str(expected_paper_count), r

        if args.screenshots:
            shot_url = make_probe_html(
                index_html,
                tmp_dir,
                "shot_tower",
                pre_js="localStorage.setItem('research-atlas.layout','tower'); localStorage.setItem('research-atlas.sky','nebula');",
            )
            shot_png = os.path.join(args.out_dir, "tower.png")
            run_chrome(chrome_bin, shot_url, screenshot=shot_png, budget=6500)
            assert os.path.getsize(shot_png) > 20000, shot_png
            print("SCREENSHOT:", shot_png)

        # 2. Star System QA
        for pid in target_ids:
            p = paper_by_id[pid]
            sys_url = make_probe_html(
                index_html,
                tmp_dir,
                "sys_" + pid.replace("-", "_"),
                pre_js=f"localStorage.setItem('research-atlas.sky','nebula'); location.hash = '#paper/{pid}';",
                post_js="""
await sleep(950);
const g = document.getElementById('galaxy');
const glErr = g.querySelector('.galaxy-gl-canvas')?.getContext('webgl2')?.getError();
const allNodes = [...g.querySelectorAll('.galaxy-node')];
const heading = document.getElementById('map-heading')?.textContent || '';
window.__qaResult = {
  renderer: g.dataset.renderer,
  glErr,
  totalNodesCount: allNodes.length,
  visibleNodesCount: allNodes.filter(b => !b.hidden).length,
  heading
};
""",
            )
            sq = extract_qa(run_chrome(chrome_bin, sys_url, dump_dom=True, budget=7500).stdout)
            print(f"STAR SYSTEM [{pid}] QA:", json.dumps(sq, ensure_ascii=False))
            assert sq and len(sq["errors"]) == 0, sq
            sr = sq["result"]
            assert sr["renderer"] == "webgl2" and sr["glErr"] == 0, sr
            assert sr["totalNodesCount"] == len(p["members"]), (sr["totalNodesCount"], len(p["members"]))
            assert p["short"] in sr["heading"], sr["heading"]

            if args.screenshots:
                shot_url = make_probe_html(
                    index_html,
                    tmp_dir,
                    "shot_" + pid.replace("-", "_"),
                    pre_js=f"localStorage.setItem('research-atlas.sky','nebula'); location.hash = '#paper/{pid}';",
                )
                shot_png = os.path.join(args.out_dir, f"{pid}.png")
                run_chrome(chrome_bin, shot_url, screenshot=shot_png, budget=6500)
                assert os.path.getsize(shot_png) > 20000, shot_png
                print("SCREENSHOT:", shot_png)

    print(f"ALL QA CHECKS PASSED ({expected_paper_count} papers, {expected_people_count} researchers, checked {len(target_ids)} star systems).")


if __name__ == "__main__":
    main()

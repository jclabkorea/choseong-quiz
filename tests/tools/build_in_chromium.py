#!/usr/bin/env python3
"""tests/tools/build_in_chromium.py — Node 없는 환경에서 쓰는 빌드/검증 드라이버.

이 저장소의 정식 빌드는 `npm run build:questions`(tools/build-questions.mjs)다.
이 스크립트는 같은 로직(tools/question-tools.js)을 **헤드리스 Chromium에서 그대로 실행**해
같은 산출물을 만든다. 로직을 두 번 구현하지 않기 위한 장치이지, 별도 규칙이 아니다.

    python3 tests/tools/build_in_chromium.py [--check-only]
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "data" / "source"
OUT_JSON = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "questions.json"
OUT_JS = ROOT / "app" / "src" / "main" / "assets" / "www" / "js" / "questions-data.js"

BUILD_JS = """
(arg) => {
  const bank = QuestionTools.buildBank(arg.parts, arg.meta);
  return { bank: bank, bundle: QuestionTools.toBundle(bank) };
}
"""
VALIDATE_JS = "(bank) => QuestionTools.validateBank(bank)"


def _launch():
    return sync_playwright()


def main() -> int:
    check_only = "--check-only" in sys.argv
    meta = json.loads((SRC / "_meta.json").read_text(encoding="utf-8"))
    parts = [
        json.loads(p.read_text(encoding="utf-8"))
        for p in sorted(SRC.glob("*.json"))
        if not p.name.startswith("_")
    ]

    with _launch() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.set_content("<!doctype html><meta charset='utf-8'><body></body>")
        page.evaluate((ROOT / "tools" / "question-tools.js").read_text(encoding="utf-8"))

        built = page.evaluate(BUILD_JS, {"parts": parts, "meta": meta})
        bank = built["bank"]

        if not check_only:
            OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
            OUT_JS.parent.mkdir(parents=True, exist_ok=True)
            OUT_JSON.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            OUT_JS.write_text(built["bundle"], encoding="utf-8")

        # 저장한 파일을 다시 읽어 검증한다(직렬화 왕복까지 확인)
        source = json.loads(OUT_JSON.read_text(encoding="utf-8")) if OUT_JSON.exists() else bank
        result = page.evaluate(VALIDATE_JS, source)
        browser.close()

    s = result["stats"]
    print(f"총 {s['total']}문항 · 초성형 {s['choseong']} ({s['ratio']*100:.1f}%) · 4지선다 {s['choice']}")
    print(f"초성 일치 {s['choseongChecked']}건 · 칩 포함 {s['chipsChecked']}건")
    print("카테고리:", s["byCategory"])
    print("난이도:", s["byDiff"])
    for w in result["warnings"][:40]:
        print("경고 -", w)
    for e in result["errors"][:60]:
        print("오류 -", e)
    print("✅ 검증 통과" if result["ok"] else f"❌ 오류 {len(result['errors'])}건")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""tests/tools/build_packs_in_chromium.py — Node 없는 환경에서 쓰는 확장 팩 빌드/검증 드라이버.

정식 빌드는 `npm run build:packs`(tools/build-packs.mjs)다. 이 스크립트는 같은 로직
(tools/question-tools.js 의 buildPack·validatePack + variants.js)을 헤드리스 Chromium에서
그대로 실행해 같은 산출물(lv11.json, 240문항)을 만든다.

    python3 tests/tools/build_packs_in_chromium.py [--check-only]
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
BANK = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "questions.json"
PACK = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "packs" / "lv11.json"
TOOLS = ROOT / "tools" / "question-tools.js"
VARIANTS = ROOT / "app" / "src" / "main" / "assets" / "www" / "js" / "variants.js"

BUILD_JS = """
(arg) => {
  const built = QuestionTools.buildPack(arg.bank, arg.oldPack, window.QUIZ_VARIANTS, arg.opts);
  return { pack: built.pack, errors: built.errors };
}
"""
VALIDATE_JS = "(pack) => QuestionTools.validatePack(pack)"


def main() -> int:
    check_only = "--check-only" in sys.argv
    bank = json.loads(BANK.read_text(encoding="utf-8"))
    old_pack = json.loads(PACK.read_text(encoding="utf-8")) if PACK.exists() and not check_only else None

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.set_content("<!doctype html><meta charset='utf-8'><body></body>")
        page.evaluate(TOOLS.read_text(encoding="utf-8"))
        page.evaluate(VARIANTS.read_text(encoding="utf-8"))

        if not check_only:
            built = page.evaluate(BUILD_JS, {
                "bank": bank, "oldPack": old_pack,
                "opts": {"addedAt": "2026-12-16", "version": "1.1.0"},
            })
            PACK.parent.mkdir(parents=True, exist_ok=True)
            PACK.write_text(json.dumps(built["pack"], ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            if built["errors"]:
                for e in built["errors"][:20]:
                    print("빌드 오류 -", e)

        pack = json.loads(PACK.read_text(encoding="utf-8"))
        result = page.evaluate(VALIDATE_JS, pack)
        browser.close()

    s = result["stats"]
    print(f"총 {s['total']}문항 · 초성형 {s['choseong']} · 4지선다 {s['choice']}")
    print(f"레벨별: {s['byLevel']}")
    print("카테고리:", s["byCategory"])
    for w in result["warnings"][:30]:
        print("경고 -", w)
    for e in result["errors"][:40]:
        print("오류 -", e)
    print("✅ 팩 검증 통과" if result["ok"] else f"❌ 오류 {len(result['errors'])}건")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

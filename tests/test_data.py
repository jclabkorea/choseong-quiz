#!/usr/bin/env python3
"""tests/test_data.py — 문제은행·번들 무결성 검사 (Node 없이 Chromium에서 실행)

    python3 tests/test_data.py

검사 항목
  1. 배포용 questions.json 이 검증기를 통과한다 (오류 0)
  2. 검증기가 실제로 오류를 잡는다 (칩 삭제·초성 변조·정답 노출 — 음성 테스트)
  3. js/questions-data.js 번들이 questions.json 과 완전히 같은 내용이다
  4. 모든 문항이 8칸/12칸 칩 판에서 풀 수 있다 (정답 글자가 판에 존재)
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools" / "question-tools.js"
BANK = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "questions.json"
BUNDLE = ROOT / "app" / "src" / "main" / "assets" / "www" / "js" / "questions-data.js"

errors, checks = [], []


def check(cond, label, detail=""):
    checks.append(bool(cond))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail) + "]") if (detail and not cond) else ""))


def main():
    bank = json.loads(BANK.read_text(encoding="utf-8"))
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        page = b.new_page()
        page.set_content("<!doctype html><meta charset='utf-8'><body></body>")
        page.evaluate(TOOLS.read_text(encoding="utf-8"))

        print("\n[1] 배포 문제은행 검증")
        res = page.evaluate("(b) => QuestionTools.validateBank(b)", bank)
        check(res["ok"], "오류 0건", res["errors"][:3])
        check(res["stats"]["total"] >= 150, "문항 150개 이상", res["stats"]["total"])
        check(0.75 <= res["stats"]["ratio"] <= 0.85, "초성형 비중 75~85%",
              round(res["stats"]["ratio"] * 100, 1))
        check(len(res["stats"]["byCategory"]) == 5, "카테고리 5종", res["stats"]["byCategory"])
        check(res["stats"]["chipsChecked"] == res["stats"]["choseong"], "칩 검사 건수 = 초성형 수")
        check(not res["warnings"], "경고 0건", res["warnings"])

        print("\n[2] 검증기 음성 테스트 (고장을 실제로 잡는가)")
        broken = json.loads(json.dumps(bank))
        broken["items"][0]["chips"] = broken["items"][0]["chips"][1:]
        r1 = page.evaluate("(b) => QuestionTools.validateBank(b)", broken)
        check(not r1["ok"], "칩을 하나 빼면 오류", r1["errors"][:1])

        broken2 = json.loads(json.dumps(bank))
        broken2["items"][1]["prompt"] = "ㄱㄱ"
        r2 = page.evaluate("(b) => QuestionTools.validateBank(b)", broken2)
        check(not r2["ok"], "초성을 틀리면 오류", r2["errors"][:1])

        broken3 = json.loads(json.dumps(bank))
        q = broken3["items"][2]
        q["question"] = q["question"] + " " + q["answer"]
        r3 = page.evaluate("(b) => QuestionTools.validateBank(b)", broken3)
        check(not r3["ok"], "질문에 정답이 노출되면 오류", r3["errors"][:1])

        print("\n[3] 칩 판으로 실제 풀이 가능 여부")
        playable = page.evaluate("""(b) => {
          const bad = [];
          for (const q of b.items) {
            if (q.answerMode !== 'choseong') continue;
            const used = new Array(q.chips.length).fill(false);
            for (const ch of Array.from(q.answer)) {
              const i = q.chips.findIndex((c, k) => c === ch && !used[k]);
              if (i < 0) { bad.push(q.id); break; }
              used[i] = true;
            }
          }
          return bad;
        }""", bank)
        check(not playable, "모든 초성 문항을 칩만으로 채울 수 있다", playable[:5])

        print("\n[4] 번들 일치")
        text = BUNDLE.read_text(encoding="utf-8")
        start = text.index("window.QUESTIONS_BANK = ") + len("window.QUESTIONS_BANK = ")
        end = text.rindex(";")
        bundled = json.loads(text[start:end])
        check(bundled == bank, "questions-data.js == questions.json",
              "문항 %d vs %d" % (len(bundled.get("items", [])), len(bank["items"])))

        b.close()

    ok = sum(1 for c in checks if c)
    print("\n결과: %d/%d 통과" % (ok, len(checks)))
    if errors:
        print("\n실패 항목")
        for e in errors:
            print(" -", e)
        return 1
    print("✅ 전체 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())

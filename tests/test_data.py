#!/usr/bin/env python3
"""tests/test_data.py — 문제은행·번들·무한 변형 무결성 검사 (Chromium에서 실행)

    python3 tests/test_data.py

검사 항목
  1. 배포용 questions.json 이 검증기를 통과한다 (오류 0)
  2. 검증기가 실제로 오류를 잡는다 (칩 삭제·초성 변조·정답 노출 — 음성 테스트)
  3. js/questions-data.js 번들이 questions.json 과 완전히 같은 내용이다
  4. 모든 문항이 8칸/12칸 칩 판에서 풀 수 있다 (정답 글자가 판에 존재)
  5. 무한 변형: 문제은행 전 문항 × 2유형이 모두 규칙을 통과하고 결정적이다
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools" / "question-tools.js"
VARIANTS = ROOT / "app" / "src" / "main" / "assets" / "www" / "js" / "variants.js"
BANK = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "questions.json"
BUNDLE = ROOT / "app" / "src" / "main" / "assets" / "www" / "js" / "questions-data.js"
PACK = ROOT / "app" / "src" / "main" / "assets" / "www" / "data" / "packs" / "lv11.json"

errors, checks = [], []


def check(cond, label, detail=""):
    checks.append(bool(cond))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail) + "]") if (detail and not cond) else ""))


def check_version_sync():
    """문서·코드의 표기 버전이 모두 같은지 (다른 AI가 일부를 빠뜨리면 실패)."""
    import re
    rd = lambda rel: (ROOT / rel).read_text(encoding="utf-8")
    ver = re.search(r"APP_VERSION = '([\d.]+)'", rd("app/src/main/assets/www/js/screens.js")).group(1)
    check(bool(ver), "버전 동기: APP_VERSION = " + ver)
    for rel in ("index.html", "app/src/main/assets/www/index.html"):
        h = rd(rel)
        tag = re.search(r"APP_VERSION_TAG = '([\d.]+)'", h).group(1)
        qs = set(re.findall(r"\.(?:js|css)\?v=([\d.]+)", h))
        check(tag == ver and qs == {ver}, "버전 동기: %s 태그·?v= 쿼리 = %s" % (rel, ver), (tag, qs))
    ah = rd("admin/index.html")
    check(set(re.findall(r"\.(?:js|css)\?v=([\d.]+)", ah)) == {ver}, "버전 동기: admin/index.html 쿼리 = " + ver)
    check("docs-data.js?v=" + ver in rd("admin/admin.js"), "버전 동기: admin.js docs-data 쿼리 = " + ver)
    top = re.search(r'"dev":\s*\{.*?"items":\s*\[\s*\{\s*"version":\s*"v([\d.]+)"', rd("admin/js/docs-data.js"), re.S).group(1)
    check(top == ver, "버전 동기: 개발 히스토리 최신 항목 = v" + ver, top)
    rm = rd("README.md")
    check(rm.startswith("# 초성상식 (Choseong Quiz) v" + ver + "\n"), "버전 동기: README 제목 = v" + ver)
    check(("**v" + ver + " ") in rm, "버전 동기: README에 v%s 항목 있음" % ver)
    dh = rd("doc/choseong-quiz-doc.html")
    check(("<span>Version <b>%s</b></span>" % ver) in dh and ("<tr><td>v%s</td>" % ver) in dh, "버전 동기: 기획서 버전·변경 이력 = v" + ver)
    check(dh == rd("doc/index.html"), "버전 동기: doc/index.html = 기획서 사본")


def main():
    bank = json.loads(BANK.read_text(encoding="utf-8"))
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        page = b.new_page()
        page.set_content("<!doctype html><meta charset='utf-8'><body></body>")
        page.evaluate(TOOLS.read_text(encoding="utf-8"))
        page.evaluate(VARIANTS.read_text(encoding="utf-8"))

        print("\n[1] 배포 문제은행 검증")
        res = page.evaluate("(b) => QuestionTools.validateBank(b)", bank)
        check(res["ok"], "오류 0건", res["errors"][:3])
        check(res["stats"]["total"] >= 150, "문항 150개 이상", res["stats"]["total"])
        check(0.75 <= res["stats"]["ratio"] <= 0.85, "초성형 비중 75~85%",
              round(res["stats"]["ratio"] * 100, 1))
        check(len(res["stats"]["byCategory"]) == 12, "카테고리 12종", res["stats"]["byCategory"])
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

        print("\n[5] 무한 변형 — 초성 ↔ 4지선다")
        variant = page.evaluate("""(b) => {
          const V = window.QUIZ_VARIANTS, Q = window.QuestionTools;
          const out = { made: 0, skipped: 0, errors: [], notDeterministic: [], wrongMode: [], answerLost: [] };
          for (const item of b.items) {
            const mode = item.answerMode === 'choice' ? 'choseong' : 'choice';
            const pool = b.items.filter(x => x.category === item.category);
            const v = V.make(item, mode, pool);
            if (!v.variant) {
              /* 숫자·영문 정답은 초성형으로 변형할 수 없다 — 원본 그대로 돌려야 한다 */
              out.skipped++;
              if (item.answerMode !== 'choice' || V.can(item, 'choseong')) out.wrongMode.push(item.id + ':skip');
              continue;
            }
            const v2 = V.make(item, mode, pool);
            out.made++;
            if (JSON.stringify(v) !== JSON.stringify(v2)) out.notDeterministic.push(item.id + ':' + mode);
            if (v.answerMode !== mode) out.wrongMode.push(item.id + ':' + mode);
            if (v.answer !== item.answer) out.answerLost.push(item.id);
            const res = Q.validateBank({ schemaVersion: 3, updatedAt: '2026-12-14', version: '1.2.0', items: [v] });
            const errs = res.errors.filter(e => !/카테고리 누락/.test(e));
            if (errs.length) out.errors.push(item.id + ':' + mode + ' ' + errs[0]);
          }
          return out;
        }""", bank)
        check(variant["made"] >= 150, "반대 유형 변형 생성", variant["made"])
        total = len(json.loads(BANK.read_text(encoding="utf-8"))["items"])
        check(variant["made"] + variant["skipped"] == total, f"{total}문항 전부 처리", variant)
        check(not variant["errors"], "모든 변형이 규칙 검증 통과", variant["errors"][:3])
        check(not variant["notDeterministic"], "같은 입력 → 같은 변형(결정적)", variant["notDeterministic"][:3])
        check(not variant["wrongMode"], "요청한 유형으로 변형됨(불가능한 정답은 건너뜀)", variant["wrongMode"][:3])
        check(not variant["answerLost"], "정답은 그대로 보존", variant["answerLost"][:3])

        print("\n[6] 난이도 1~5 분류")
        diff = page.evaluate("""(b) => {
          const bad = b.items.filter(q => !(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 5));
          const by = {};
          b.items.forEach(q => { by[q.difficulty] = (by[q.difficulty] || 0) + 1; });
          const avgLen = (lv) => {
            const arr = b.items.filter(q => q.difficulty === lv);
            return arr.length ? arr.reduce((n, q) => n + Array.from(q.answer).length, 0) / arr.length : 0;
          };
          return { bad: bad.map(q => q.id), by, l1: avgLen(1), l5: avgLen(5) };
        }""", bank)
        check(not diff["bad"], "모든 문항이 1~5 정수 난이도", diff["bad"][:5])
        check(all(diff["by"].get(str(i), diff["by"].get(i, 0)) >= 1 for i in range(1, 6)), "난이도 1~5 모두 존재", diff["by"])
        check(diff["l1"] < diff["l5"], "Lv.1 평균 답 길이 < Lv.5 (쉬운 낱말이 낮은 난이도)", [diff["l1"], diff["l5"]])
        check(all(diff["by"].get(str(i), diff["by"].get(i, 0)) >= 4 for i in range(1, 6)), "난이도별 최소 4문항", diff["by"])

        print("\n[7] 확장 팩 lv11.json — 240문항 (12주제 × 10문항 × 2레벨)")
        pack = json.loads(PACK.read_text(encoding="utf-8"))
        rp = page.evaluate("(p) => QuestionTools.validatePack(p)", pack)
        check(rp["ok"], "팩 검증 오류 0건", rp["errors"][:3])
        check(not rp["warnings"], "팩 경고 0건", rp["warnings"][:3])
        check(pack.get("count") == 240 and len(pack["items"]) == 240, "팩 240문항 · count 240", pack.get("count"))
        check(pack.get("levels") == [11, 12], "팩 levels [11, 12]", pack.get("levels"))
        cats = sorted(set(q["category"] for q in bank["items"]))
        dist = {}
        for q in pack["items"]:
            dist[(q["level"], q["category"])] = dist.get((q["level"], q["category"]), 0) + 1
        check(len(cats) == 12 and len(dist) == 24
              and all(dist.get((lv, c)) == 10 for lv in (11, 12) for c in cats),
              "Lv.11·Lv.12 각 12주제 × 10문항(120 + 120)",
              sorted((k, v) for k, v in dist.items() if v != 10)[:5])
        check(sum(1 for q in pack["items"] if q["level"] == 11) == 120
              and sum(1 for q in pack["items"] if q["level"] == 12) == 120,
              "11단계 120문항 · 12단계 120문항")
        bank_by_id = {q["id"]: q for q in bank["items"]}
        froms = [q.get("from") for q in pack["items"]]
        check(all(f in bank_by_id for f in froms), "팩 문항 from 이 모두 원본 은행 문항",
              [f for f in froms if f not in bank_by_id][:3])
        check(len(set(froms)) == 240, "원본 문항 240개를 겹치지 않게 사용", len(set(froms)))
        check(all(q["question"] == bank_by_id[q["from"]]["question"]
                  and q["answer"] == bank_by_id[q["from"]]["answer"]
                  for q in pack["items"] if q.get("from") in bank_by_id),
              "팩 문항 질문·정답은 원본과 같다(유형만 반전)")
        pack_chips = page.evaluate("""(p) => {
          const bad = [];
          for (const q of p.items) {
            if (q.answerMode !== 'choseong') continue;
            const used = new Array(q.chips.length).fill(false);
            for (const ch of Array.from(q.answer)) {
              const i = q.chips.findIndex((c, k) => c === ch && !used[k]);
              if (i < 0) { bad.push(q.id); break; }
              used[i] = true;
            }
          }
          return bad;
        }""", pack)
        check(not pack_chips, "팩 초성형 문항을 칩만으로 채울 수 있다", pack_chips[:5])
        broken_pack = json.loads(json.dumps(pack))
        broken_pack["items"] = broken_pack["items"][:-1]
        rbp = page.evaluate("(p) => QuestionTools.validatePack(p)", broken_pack)
        check(not rbp["ok"], "검증기 음성 테스트 — 팩 문항을 빼면 오류", rbp["errors"][:2])

        b.close()

    check_version_sync()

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

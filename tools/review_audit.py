"""Reproduce the review counts in VOC.md. Python 3.10+, GitHub CLI read access.

Fetch fixed snapshots into memory only. Do not log user profiles or review text.
This measures keyword mentions, not sentiment, bug counts or demand forecasts.
"""
from collections import Counter
import csv
import io
import json
import re
from subprocess import check_output
from unicodedata import normalize

FIELD = "BORB-CHOI/pain-minor", "f4e48cb34406c13bd7306ea02f3ddd9471b6ed25"
MOBILE = "crepeia/google-play-store-scraper-game-addiction", "d61cd48e98a08646c034b828d143c11579fe8bd7"
IDLE = "namojo/game-review", "caacabfb358552ee5a9a73ea757c95908873a4ec"

# Match on the review body only. One match per theme per distinct review.
THEMES = {
    "history": r"기록|저장|복기|스코어카드|이력|히스토리|저번|예전.*데이터|\bsav(?:e|ed|ing)|salv[aeo]|progres|recuper|perdi\b|backup",
    "analysis": r"데이터|분석|평균|비교|통계|구질|궤적|비거리|탄도|캐리|편차|estat[ií]stic|compar|analis|stats",
    "video": r"스윙|동영상|영상|나스모|리플레이|replay|v[ií]deo|swing",
    "clarity": r"불편|복잡|보기.?힘|가독|한눈|글자|글씨|버튼|찾기|직관|튜토리얼|사용법|tutoria|confus|letra|bot[aã]o|instructions",
    "social": r"동반|친구|공유|지인|동호회|카톡|카카오톡|같은.?팀|함께|amig|juntos|compartilh|friend|share",
    "wait": r"기다|대기|시간제|방치|오프라인|에너지|espera|demora|energia|off.?line|wait|energy|idle",
    "control": r"조작|공략|바람|물리|타이밍|방향|난이도|vento|f[ií]sica|tacad|mira\b|jogabilid|controle|estrat[eé]gia|timing|aiming|physics",
    "sound": r"소리|효과음|배경음|음량|사운드|음악|볼륨|레디음|준비음|\bsom\b|m[uú]sica|[aá]udio|sound|volume|mute",
}


def get(repo, path):
    name, sha = repo
    endpoint = f"repos/{name}/contents/{path}?ref={sha}"
    return check_output(["gh", "api", endpoint, "-H", "Accept: application/vnd.github.raw+json"]).decode("utf-8-sig")


def sources():
    for name, app in [("GDR", "com.golfzon.android.GDR"),
                      ("스마트캐디", "com.golfbuddy.smartcaddie"),
                      ("프렌즈 스크린", "com.maumgolf.tupVision")]:
        rows = json.loads(get(FIELD, f"data/stores/google-play/reviews/{app}.json"))["reviews"]
        yield name, [(r["reviewId"], r["reviewText"], r["rating"], r["reviewDate"]) for r in rows]
    for name, app in [("Golf Clash", "com.playdemic.golf.android"),
                      ("New Star Soccer", "com.newstargames.newstarsoccer"),
                      ("Top Eleven", "eu.nordeus.topeleven.android"),
                      ("The Sims Mobile", "com.ea.gp.simsmobile"),
                      ("The Sims FreePlay", "com.ea.games.simsfreeplay_row"),
                      ("Pou", "me.pou.app")]:
        data = get(MOBILE, f"var/data/{app}/MOST_RELEVANT.csv")
        rows = list(csv.DictReader(io.StringIO(data)))
        yield name, [(app + "#" + r[""], r["content"], int(r["score"]), r["at"]) for r in rows]
    rows = json.loads(get(IDLE, "data/reviews.json"))["reviews"]
    # The keyword dictionary covers only these three languages.
    yield "원시인 형님들 키우기", [(r["source_review_id"], r["text"], r["rating"], r["created_at"])
                           for r in rows if r["lang"] in {"ko", "pt", "en"}]


def audit():
    ids, contents = set(), set()
    for app, rows in sources():
        selected = []
        for uid, text, score, date in rows:
            body = normalize("NFKC", text or "").casefold()
            key = "".join(ch for ch in body if ch.isalnum())
            if not uid or uid in ids or key in contents or len(key) < 18:
                continue
            ids.add(uid)
            contents.add(key)
            tags = [label for label, pattern in THEMES.items() if re.search(pattern, body)]
            selected.append((uid, body, score, date, tags))
        yield app, len(rows), selected


if __name__ == "__main__":
    print("app,raw,unique,from,to,4-5 stars," + ",".join(THEMES))
    total = 0
    for name, n, reviews in audit():
        counts = Counter(t for *_, tags in reviews for t in tags)
        dates = [date[:10] for _, _, _, date, _ in reviews]
        total += len(reviews)
        print(name, n, len(reviews), min(dates), max(dates),
              sum(score >= 4 for _, _, score, *_ in reviews), *(counts[k] for k in THEMES), sep=",")
    print("Total", total)

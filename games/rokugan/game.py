"""Turn order, placement and simultaneous province resolution."""
from collections import Counter
import json
from pathlib import Path
import secrets
import variants

CLANS = ["Краб", "Лев", "Дракон", "Единорог", "Скорпион", "Феникс", "Журавль"]
UNITS = ("Армия", "Флот", "Синоби", "Благословение", "Погром", "Дипломатия", "Блеф")
MAP = json.loads((Path(__file__).parent / "static" / "board.json").read_text(encoding="utf-8"))
LAND = {frozenset((str(a), str(b))) for a, b, _, _ in MAP["landBorders"]}
SETUP_TOKENS = {2:11, 3:7, 4:5, 5:4}
TOKEN_STRENGTHS = {
    "Армия": (1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5),
    "Флот": (1, 2, 3, 4),
    "Синоби": (1, 2, 3, 4),
    "Благословение": (1, 2, 3),
    "Погром": (0, 0),
    "Дипломатия": (0, 0),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def begin(s):
    board = {
        str(p["id"]): dict(name=p["name"], region=MAP["regions"][p["region"]][0],
                           capital=p["capital"], coast=p["coastal"], value=p["stars"],
                           desert=p["region"].startswith("desert"), owner=None, fort=0, special="")
        for p in MAP["provinces"]
    }
    first = secrets.choice(list(s["players"]))
    for uid, p in s["players"].items():
        province = next(v for v in board.values() if v["capital"] and v["region"] == p["clan"])
        province["owner"] = uid
    s.update(board=board, board_version=2, stage="goals", turn=first, first=first, round=1,
             orders=[], history=[], inventories={uid: inventory() for uid in s["players"]},
             remaining=dict.fromkeys(s["players"],1), campaign=variants.new_campaign(s["players"]))


def refresh_map_labels(s):
    """Keep stored tables aligned with text on the current map."""
    if s.get("board_version") != 2:
        return False
    changed = False
    for province in MAP["provinces"]:
        stored = s["board"].get(str(province["id"]))
        if stored is not None:
            name, region = province["name"], MAP["regions"][province["region"]][0]
            if stored.get("name") != name or stored["region"] != region:
                stored.update(name=name, region=region)
                changed = True
    return changed


def inventory():
    bag = [{"id": f"{unit}-{i}", "unit": unit, "power": power}
           for unit, strengths in TOKEN_STRENGTHS.items() for i, power in enumerate(strengths)]
    secrets.SystemRandom().shuffle(bag)
    return {"bag": bag, "hand": [{"id": "blank", "unit": "Блеф", "power": 0}]}


def adjacent(s, a, b):
    if s.get("board_version") == 2:
        return frozenset((a, b)) in LAND
    y, x = divmod(int(a), 4)
    yy, xx = divmod(int(b), 4)
    return abs(y-yy) + abs(x-xx) == 1


def next_player(s, after, candidates):
    ids = list(s["players"])
    start = ids.index(after)
    return next(ids[(start+i) % len(ids)] for i in range(1,len(ids)+1)
                if ids[(start+i) % len(ids)] in candidates)


def resolve(s):
    board, orders = s["board"], s["orders"]
    campaign = s.get("campaign")
    source_forts = {id: p["fort"] for id,p in board.items()}
    empty = {id for id,p in board.items() if p["owner"] is None and not p["special"]}
    burned = set()
    for o in orders:
        if o["unit"] == "Погром" and (
            any(p["owner"] == o["by"] and not p["special"] and adjacent(s,k,o["to"]) for k,p in board.items())
            or any(t["by"] == o["by"] and t["to"] == o["to"] and t["unit"] == "Синоби" for t in orders)
        ):
            burned.add(o["to"])
    peace = {o["to"] for o in orders if o["unit"] == "Дипломатия"} - burned
    blocked = burned | peace
    results = []
    for k,p in board.items():
        battle = None
        if k in burned:
            p.update(special="Пепел", owner=None, fort=0)
        elif k in peace:
            p["special"] = "Мир"
        elif not p["special"]:
            groups = {}
            for o in orders:
                if o["to"] == k and o["from"] not in blocked and o["unit"] in UNITS[:3]:
                    groups.setdefault(o["by"], []).append(o)
            if not groups:
                continue
            owner = p["owner"]
            forces = {uid: sum(o["power"] for o in team) for uid, team in groups.items()}
            if campaign is not None:
                for uid, team in groups.items():
                    forces[uid] += variants.force_bonus(s,uid,team,owner,source_forts)
            defense = p["fort"] + 2*int(p["capital"]) + forces.pop(owner, 0)
            if campaign is not None:
                defense += variants.defense_bonus(s,owner,p,k,empty,LAND)
            battle = {"attacks": dict(forces), "defender": owner, "defense": defense}
            peak = max(forces.values(), default=0)
            leaders = [uid for uid,n in forces.items() if n == peak]
            if peak > defense and len(leaders) == 1:
                p.update(owner=leaders[0], fort=0)
            elif owner:
                p["fort"] += 1
        else:
            continue
        results.append(dict(province=k, owner=p["owner"], special=p["special"], battle=battle))
    entry = dict(round=s["round"], orders=orders, results=results)
    if campaign is not None:
        entry["cards"] = campaign["events"]
        if s["round"] < 5:
            variants.award_regions(s)
    s["history"].append(entry)
    s["orders"] = []


def advance(s):
    if s.get("phase") != "playing" or "turn" not in s:
        return
    active = [k for k,p in s["players"].items() if p["active"]]
    if not active:
        s["phase"] = "finished"
        return
    pending = [k for k in active if s["remaining"][k] > 0]
    if pending:
        s["turn"] = next_player(s,s["turn"],pending)
        return
    if s["stage"] == "goals":
        s["stage"] = "setup"
        s["remaining"] = dict.fromkeys(active,SETUP_TOKENS[len(s["players"])])
        s["turn"] = s["first"] if s["first"] in active else next_player(s,s["first"],active)
        return
    if s["stage"] == "orders":
        resolve(s)
        if s["round"] == 5:
            s["phase"] = "finished"
            return
        s["round"] += 1
        s["first"] = next_player(s,s["first"],active)
        if "campaign" in s:
            variants.reset_round(s["campaign"])
    s["stage"] = "orders"
    s["ronin"] = [uid for uid in active if not any(p["owner"] == uid for p in s["board"].values())]
    if "inventories" in s:
        s["remaining"] = {}
        for uid in active:
            entry = s["inventories"][uid]
            hand, bag = entry["hand"], entry["bag"]
            if not any(token["id"] == "blank" for token in hand):
                hand.append({"id": "blank", "unit": "Блеф", "power": 0})
            while bag and len(hand) < 6:
                hand.append(bag.pop())
            s["remaining"][uid] = len(hand)-1
    else:
        s["remaining"] = dict.fromkeys(active,5)
    s["turn"] = s["first"] if s["first"] in active else next_player(s,s["first"],active)


def move(s, uid, data):
    require(s.get("turn") == uid and s["players"][uid]["active"], "Сейчас ход другого игрока.")
    require(data.get("step") == [s["round"],s["stage"],s["remaining"][uid]], "Ход уже изменился.")
    if s["stage"] == "goals":
        variants.pick_goal(s,uid,data.get("goal"))
        s["remaining"][uid] = 0
        advance(s)
        return
    if data.get("card") is not None:
        require(s["stage"] == "orders" and "campaign" in s, "Карты доступны в фазе приказов.")
        variants.play_card(s,uid,data)
        return
    ronin = uid in s.get("ronin", [])
    if ronin and data.get("unit") == "Пропуск":
        s["remaining"][uid] = 0
        advance(s)
        return
    if data.get("discard") is True:
        require(s["stage"] == "orders" and "inventories" in s, "Сброс сейчас недоступен.")
        hand = s["inventories"][uid]["hand"]
        token = next((item for item in hand if item["id"] == data.get("token")), None)
        require(token is not None, "Выберите жетон из своей руки.")
        hand.remove(token)
        s["remaining"][uid] -= 1
        advance(s)
        return
    k = data.get("to")
    require(isinstance(k,str) and k in s["board"], "Выберите провинцию.")
    p = s["board"][k]
    if s["stage"] == "setup":
        require(not p["owner"], "Провинция занята.")
        p["owner"] = uid
    else:
        unit, source = data.get("unit"), data.get("source","")
        hand = s["inventories"][uid]["hand"] if "inventories" in s else None
        if hand is not None:
            token = next((item for item in hand if item["id"] == data.get("token")), None)
            require(token is not None, "Выберите жетон из своей руки.")
            unit, power = token["unit"], token["power"]
        else:
            power = data.get("power")
            require(type(power) is int and 1 <= power <= 6, "Введите силу жетона от 1 до 6.")
        require(unit in UNITS and not p["special"], "Недоступный приказ.")
        own = uid == p["owner"]
        if unit == "Армия" and not own:
            require(isinstance(source,str) and source in s["board"] and adjacent(s,source,k)
                    and not s["board"][source]["special"] and (ronin or s["board"][source]["owner"] == uid),
                    "Для армии выберите свою соседнюю провинцию.")
        elif unit == "Флот":
            require(p["coast"], "Флоту нужен берег.")
            source = "" if own else "sea"
        else:
            source = ""
        if source:
            require(not any({o["from"],o["to"]} == {source,k} for o in s["orders"]), "Граница занята.")
        require(unit != "Дипломатия" or own, "Дипломатия требует своей провинции.")
        require(unit != "Погром" or (not own and not ronin), "Этот погром недоступен.")
        if unit == "Благословение":
            eligible = [(i,o) for i,o in enumerate(s["orders"])
                        if o["by"] == uid and o["to"] == k and o["unit"] in UNITS[:3] and not o.get("bonus")]
            index = data.get("bless_order")
            if index is None:
                target = eligible[-1][1] if eligible else None
            else:
                target = next((order for i,order in eligible if type(index) is int and i == index), None)
            require(target, "В провинции нужен ваш боевой приказ без благословения.")
            target["bonus"] = power
            target["power"] += power
        else:
            s["orders"].append({"by":uid,"unit":unit,"from":source,"to":k,"power":power})
        if hand is not None:
            hand.remove(token)
    s["remaining"][uid] -= 1
    advance(s)


def view(s, uid):
    public = {key: value for key, value in s.items() if key not in ("inventories","campaign")}
    if "campaign" in s:
        public["campaign"] = variants.campaign_view(s,uid)
    if "inventories" in s:
        public["hand"] = s["inventories"].get(uid, {}).get("hand", [])
    public["orders"] = [dict(o) if o["by"] == uid else
                        {key:o[key] for key in ("by","to","from","bonus") if key in o}
                        for o in s.get("orders",[])]
    if s["phase"] == "finished":
        scores = Counter(dict.fromkeys(s["players"], 0))
        provinces = Counter()
        controlled = Counter()
        for p in s["board"].values():
            if p["special"] == "Пепел":
                continue
            if p["owner"]:
                provinces[p["owner"]] += 1
            if p.get("desert") or p["region"].startswith("Тени"):
                continue
            if p["owner"]:
                scores[p["owner"]] += p["value"] + p["fort"]
        for owner in variants.regions_owned(s["board"]).values():
            scores[owner] += 5
            controlled[owner] += 1
        if "campaign" in s:
            bonuses = variants.final_bonuses(s)
            public["bonuses"] = bonuses
            for owner, award in bonuses.items():
                scores[owner] += award["goal_points"] + award["clan_points"]
        public["scores"] = scores
        ranking = {uid: (score, controlled[uid], provinces[uid]) for uid,score in scores.items()}
        if s.get("finish_reason") == "concession":
            public["winners"] = s["concession_winners"]
        elif ranking:
            best = max(ranking.values())
            public["winners"] = [uid for uid, rank in ranking.items() if rank == best]
    return public

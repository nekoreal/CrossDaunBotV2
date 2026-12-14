"""Turn order, placement and simultaneous province resolution."""
from collections import Counter
import json
from pathlib import Path
import secrets
import campaign_rules
import regional_cards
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
TOKEN_REFERENCE = {**TOKEN_STRENGTHS, "Блеф": (0,)}
CLAN_TOKEN_UPGRADES = {
    "Краб": ("Армия", 2, 3),
    "Лев": ("Армия", 4, 5),
    "Дракон": ("Благословение", 1, 3),
    "Единорог": ("Армия", 1, 4),
    "Скорпион": ("Синоби", 1, 3),
    "Феникс": ("Благословение", 1, 2),
    "Журавль": ("Флот", 1, 3),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def begin(s, original_cards=True):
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
             orders=[], history=[], clan_tokens=True,
             inventories={uid: inventory(p["clan"]) for uid,p in s["players"].items()},
             remaining=dict.fromkeys(s["players"],1),
             campaign=variants.new_campaign(s["players"], first if original_cards else None))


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


def token_loadout(clan):
    loadout = dict(TOKEN_REFERENCE)
    if clan is not None:
        unit, old_power, new_power = CLAN_TOKEN_UPGRADES[clan]
        strengths = list(loadout[unit])
        strengths[strengths.index(old_power)] = new_power
        loadout[unit] = tuple(sorted(strengths))
    return loadout


def inventory(clan=None):
    bag = [{"id": f"{unit}-{i}", "unit": unit, "power": power}
           for unit, strengths in token_loadout(clan).items() if unit != "Блеф"
           for i, power in enumerate(strengths)]
    secrets.SystemRandom().shuffle(bag)
    return {"bag": bag, "hand": [{"id": "blank", "unit": "Блеф", "power": 0}]}


def adjacent(s, a, b):
    if s.get("board_version") == 2:
        return frozenset((a, b)) in LAND
    y, x = divmod(int(a), 4)
    yy, xx = divmod(int(b), 4)
    return abs(y-yy) + abs(x-xx) == 1


def placement_options(s, uid, target, ignored=None):
    """Map available locations to the token types that work there."""
    board = s["board"]
    province = board[target]
    if not regional_cards.can_depart(province):
        return {}
    if province["owner"] == uid:
        center = ["Армия", "Синоби", "Дипломатия"]
        if province["special"] == "Поле битвы" or uid in s.get("ronin", []):
            center.remove("Дипломатия")
        if regional_cards.is_coastal(province):
            center.append("Флот")
        return {"center": center}
    if province["special"] == "Святилище":
        return {}

    ronin = uid in s.get("ronin", [])
    slots = {"center": ["Синоби"]}
    if not ronin and province["special"] != "Поле битвы":
        slots["center"].append("Погром")
    occupied = {frozenset((order["from"], order["to"])) for order in s["orders"]
                if order is not ignored and order["from"]}
    if province["coast"] and frozenset(("sea", target)) not in occupied:
        slots["sea"] = ["Флот"]
    for source, neighbor in board.items():
        if not regional_cards.can_depart(neighbor) or (neighbor["special"] == "Святилище" and neighbor["owner"] != uid):
            continue
        if adjacent(s, source, target) and frozenset((source, target)) not in occupied:
            units = []
            if ronin or neighbor["owner"] == uid:
                units.append("Армия")
            if province["special"] == "Гавань":
                units.append("Флот")
            if units:
                slots[source] = units
    return slots


def next_player(s, after, candidates):
    ids = list(s["players"])
    start = ids.index(after)
    return next(ids[(start+i) % len(ids)] for i in range(1,len(ids)+1)
                if ids[(start+i) % len(ids)] in candidates)


def record_activity(s, kind, **details):
    s.setdefault("activity", []).append({"kind":kind, "round":s["round"], **details})


def acknowledge_scout(s, uid, index):
    events = s.get("activity", [])
    require(type(index) is int and 0 <= index < len(events), "Разведка не найдена.")
    event = events[index]
    require(event["kind"] == "card" and event.get("effect") == "scout" and event["by"] == uid,
            "Эту разведку подтверждает сыгравший карту.")
    event["seen"] = True


def province_honor(province):
    if not variants.honor_eligible(province):
        return 0
    bonus = province.get("card_bonus", {})
    return bonus.get("base_honor", province["value"]) + province["fort"] + bonus.get("honor", 0)


def province_defense(state, target, province, empty):
    if province["special"] == "Пепел":
        return 0
    defense = province["fort"] + 2*int(province["capital"]) + province.get("card_bonus", {}).get("defense", 0)
    if "campaign" in state:
        defense += variants.defense_bonus(state, province["owner"], province, target, empty, LAND)
    return defense


def resolve(s):
    board = s["board"]
    orders = [order for order in s["orders"] if not order.get("feint")]
    campaign = s.get("campaign")
    if campaign and campaign.get("original_cards"):
        orders = [o for o in orders if o["unit"] in
                  placement_options(s, o["by"], o["to"], ignored=o).get(o["from"] or "center", [])]
    source_forts = {id: p["fort"] for id,p in board.items()}
    empty = {id for id,p in board.items() if p["owner"] is None
             and regional_cards.can_depart(p) and p["special"] != "Святилище"}
    burned = set()
    for o in orders:
        if o["unit"] == "Погром" and (
            any(p["owner"] == o["by"] and regional_cards.can_depart(p) and adjacent(s,k,o["to"]) for k,p in board.items())
            or any(t["by"] == o["by"] and t["to"] == o["to"] and t["unit"] == "Синоби" for t in orders)
        ):
            burned.add(o["to"])
    peace = {o["to"] for o in orders if o["unit"] == "Дипломатия"} - burned
    blocked = burned | peace
    results = []
    for k,p in board.items():
        battle = None
        fortified = False
        if k in burned:
            regional_cards.replace_special(p, "Пепел")
        elif k in peace:
            regional_cards.replace_special(p, "Мир")
        elif regional_cards.can_depart(p):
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
            defense = province_defense(s, k, p, empty) + forces.pop(owner, 0)
            battle = {"attacks": dict(forces), "defender": owner, "defense": defense}
            peak = max(forces.values(), default=0)
            leaders = [uid for uid,n in forces.items() if n == peak]
            if peak > defense and len(leaders) == 1:
                p.update(owner=leaders[0], fort=0)
                p.pop("control_down", None)
            elif owner:
                p["fort"] += 1
                fortified = True
        else:
            continue
        results.append(dict(province=k, owner=p["owner"], special=p["special"], battle=battle,
                            fortified=fortified, honor=province_honor(p)))
    entry = dict(round=s["round"], orders=s["orders"], results=results,
                 discards=s.pop("manual_discards", []))
    if campaign is not None:
        entry["cards"] = campaign["events"]
        if s["round"] < 5 or campaign.get("original_cards"):
            variants.award_regions(s)
    s["history"].append(entry)
    s["orders"] = []
    s.pop("orders_revision", None)
    record_activity(s, "reveal")


def advance(s):
    if s.get("phase") != "playing" or "turn" not in s:
        return
    active = [k for k,p in s["players"].items() if p["active"]]
    if not active:
        s["phase"] = "finished"
        return
    campaign = s.get("campaign", {})
    if campaign.get("pending_card", {}).get("by") not in active:
        campaign.pop("pending_card", None)
    if s["stage"] == "upkeep":
        advance_upkeep(s)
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
        if campaign.get("original_cards"):
            s["first"], reason = campaign_rules.choose_first(s, active)
            record_activity(s, "initiative", by=s["first"], reason=reason)
        else:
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
    if campaign.get("original_cards") and s["round"] > 1:
        candidates = upkeep_candidates(s)
        if candidates:
            s["stage"] = "upkeep"
            s["upkeep_passed"] = []
            if s["turn"] not in candidates:
                s["turn"] = next_player(s, s["turn"], candidates)


def upkeep_candidates(s):
    campaign = s["campaign"]
    return [uid for uid,p in s["players"].items() if p["active"]
            and uid not in s.get("upkeep_passed", [])
            and any(ref.startswith("region:") and variants.card_effect(campaign, ref) not in regional_cards.SHADOW_CARDS
                    for ref in campaign["players"][uid]["cards"])]


def advance_upkeep(s):
    candidates = upkeep_candidates(s)
    if candidates:
        s["turn"] = next_player(s, s["turn"], candidates)
        return
    active = [uid for uid,p in s["players"].items() if p["active"]]
    s.pop("upkeep_passed", None)
    s["stage"] = "orders"
    pending = [uid for uid in active if s["remaining"][uid] > 0]
    s["turn"] = s["first"]
    if s["first"] not in pending:
        advance(s)


def check_turn(s, uid, data):
    require(s.get("turn") == uid and s["players"][uid]["active"], "Сейчас ход другого игрока.")
    require(data.get("step") == [s["round"],s["stage"],s["remaining"][uid]], "Ход уже изменился.")


def card_options(s, uid, data):
    check_turn(s, uid, data)
    campaign = s.get("campaign", {})
    reference = data.get("card")
    require(campaign.get("original_cards") and isinstance(reference, str), "Выберите доступную карту.")
    player = campaign["players"][uid]
    pending = campaign.get("pending_card", {}).get("by") == uid
    if reference == "dark_finish":
        require(pending and s["stage"] == "orders", "Нет просмотренных приказов для сброса.")
        effect = reference
    elif reference == "first_player":
        require(not pending and s["stage"] == "orders" and variants.first_player_card_available(s, uid, player),
                "Карта первого игрока сейчас недоступна.")
        effect = reference
    else:
        require(not pending and reference.startswith("region:") and reference in player["cards"],
                "Выберите доступную карту.")
        effect = variants.card_effect(campaign, reference)
        stage = "orders" if effect in regional_cards.SHADOW_CARDS else "upkeep"
        require(stage == s["stage"], "Карта недоступна в этой фазе.")
    require(data.get("orders_revision", 0) == s.get("orders_revision", 0),
            "Жетоны на поле изменились. Выберите цель заново.")
    return effect, regional_cards.next_choice(s, uid, effect, data.get("selections", []),
                                              discard_piles(s, uid)[uid], placement_options)


def play_regional_card(s, uid, data):
    effect, pending_step = card_options(s, uid, data)
    require(pending_step is None, "Выберите все цели карты.")
    campaign = s["campaign"]
    player = campaign["players"][uid]
    reference = data["card"]
    event = regional_cards.apply(s, uid, effect, data.get("selections", []))
    if reference.startswith("region:"):
        region = reference.removeprefix("region:")
        player["cards"].remove(reference)
        campaign["claimed"].pop(region, None)
        campaign["spent_regions"].append(region)
        event["region"] = region
    if effect == "first_player":
        player["first_card_round"] = s["round"]
    campaign["events"].append(event)
    record_activity(s, "card", **event)
    if s["stage"] == "upkeep":
        s["upkeep_passed"] = []
        advance_upkeep(s)
    elif effect == "purge":
        s["remaining"][uid] -= 1
        advance(s)


def move(s, uid, data):
    check_turn(s, uid, data)
    campaign = s.get("campaign", {})
    reference = data.get("card")
    if campaign.get("original_cards"):
        if isinstance(reference, str) and (reference.startswith("region:") or reference in ("first_player", "dark_finish")):
            play_regional_card(s, uid, data)
            return
        require(campaign.get("pending_card", {}).get("by") != uid, "Сначала завершите розыгрыш карты пустыни.")
        if s["stage"] == "upkeep":
            require(data.get("upkeep_pass") is True, "Разыграйте карту региона или пропустите.")
            s["upkeep_passed"].append(uid)
            record_activity(s, "upkeep_pass", by=uid)
            advance_upkeep(s)
            return
    if data.get("card_order") is not None or data.get("bless_order") is not None:
        require(data.get("orders_revision", 0) == s.get("orders_revision", 0),
                "Жетоны на поле изменились. Выберите цель заново.")
    if s["stage"] == "goals":
        variants.pick_goal(s,uid,data.get("goal"))
        record_activity(s, "goal", by=uid)
        s["remaining"][uid] = 0
        advance(s)
        return
    if data.get("card") is not None:
        require(s["stage"] == "orders" and "campaign" in s, "Карты доступны в фазе приказов.")
        variants.play_card(s,uid,data)
        event = s["campaign"]["events"][-1]
        record_activity(s, "card", **event)
        return
    ronin = uid in s.get("ronin", [])
    if ronin and data.get("unit") == "Пропуск":
        record_activity(s, "pass", by=uid)
        s["remaining"][uid] = 0
        advance(s)
        return
    if data.get("discard") is True:
        require(s["stage"] == "orders" and "inventories" in s, "Сброс сейчас недоступен.")
        hand = s["inventories"][uid]["hand"]
        token = next((item for item in hand if item["id"] == data.get("token")), None)
        require(token is not None, "Выберите жетон из своей руки.")
        if token["unit"] != "Блеф":
            s.setdefault("manual_discards", []).append({"by":uid, "unit":token["unit"], "power":token["power"]})
        hand.remove(token)
        record_activity(s, "discard", by=uid)
        s["remaining"][uid] -= 1
        advance(s)
        return
    k = data.get("to")
    require(isinstance(k,str) and k in s["board"], "Выберите провинцию.")
    p = s["board"][k]
    if s["stage"] == "setup":
        require(not p.get("desert"), "Пустынные земли нельзя занимать при стартовой расстановке.")
        require(not p["owner"], "Провинция занята.")
        p["owner"] = uid
        record_activity(s, "claim", by=uid, to=k)
    else:
        unit = data.get("unit")
        hand = s["inventories"][uid]["hand"] if "inventories" in s else None
        if hand is not None:
            token = next((item for item in hand if item["id"] == data.get("token")), None)
            require(token is not None, "Выберите жетон из своей руки.")
            unit, power = token["unit"], token["power"]
        else:
            power = data.get("power")
            require(type(power) is int and 1 <= power <= 6, "Введите силу жетона от 1 до 6.")
        require(unit in UNITS and regional_cards.can_depart(p), "Недоступный приказ.")
        require(unit != "Блеф" or not campaign.get("players", {}).get(uid, {}).get("bluff_blocked"),
                "В этом раунде карта соперника запрещает ваш жетон блефа.")
        require(not ronin or unit not in ("Погром", "Дипломатия"), "Ронину этот жетон недоступен.")
        if unit == "Благословение":
            eligible = [(i,o) for i,o in enumerate(s["orders"])
                        if o["by"] == uid and o["to"] == k and o["unit"] in UNITS[:3]
                        and not o.get("bonus") and not o.get("faceup")]
            index = data.get("bless_order")
            if index is None:
                target = eligible[-1][1] if eligible else None
            else:
                target = next((order for i,order in eligible if type(index) is int and i == index), None)
            require(target, "В провинции нужен ваш боевой приказ без благословения.")
            target["bonus"] = power
            target["power"] += power
            record_activity(s, "bless", by=uid, to=k, order_index=next(i for i,o in eligible if o is target),
                            origin=target["from"])
        else:
            placement = data.get("placement")
            if placement is None:
                # Requests from older clients inferred the slot from the token type.
                placement = "center"
                if uid != p["owner"]:
                    if unit == "Армия":
                        placement = data.get("source")
                    elif unit == "Флот":
                        placement = "sea"
            options = placement_options(s, uid, k)
            require(isinstance(placement, str) and placement in options, "Это место недоступно для жетона.")
            order = {"by":uid, "unit":unit, "from":"" if placement == "center" else placement, "to":k, "power":power}
            if hand is not None and campaign.get("original_cards"):
                order["token_id"] = token["id"]
            if unit != "Блеф" and unit not in options[placement]:
                require(data.get("as_bluff") is True,
                        "Жетон здесь не сработает. Подтвердите размещение для блефа.")
                order["feint"] = True
            s["orders"].append(order)
            record_activity(s, "order", by=uid, to=k, order_index=len(s["orders"])-1, origin=order["from"])
        if hand is not None:
            hand.remove(token)
    s["remaining"][uid] -= 1
    advance(s)


def discard_piles(s, viewer):
    piles = {uid: Counter() for uid in s["players"]}
    for entry in s.get("history", []):
        for token in entry.get("discards", []):
            piles[token["by"]][token["unit"], token["power"]] += 1
        for order in entry["orders"]:
            if order["unit"] != "Блеф":
                bonus = order.get("bonus", 0)
                piles[order["by"]][order["unit"], order["power"]-bonus] += 1
                if bonus:
                    piles[order["by"]]["Благословение", bonus] += 1
    for token in s.get("manual_discards", []):
        if token["by"] == viewer or token.get("revealed"):
            piles[token["by"]][token["unit"], token["power"]] += 1
    for uid, player in s.get("campaign", {}).get("players", {}).items():
        for key, count in player.get("recovered", {}).items():
            unit, power = key.rsplit(":", 1)
            piles[uid][unit, int(power)] -= count
    return {
        uid: [{"unit": unit, "power": power, "count": count} for (unit, power), count in sorted(pile.items()) if count > 0]
        for uid, pile in piles.items()
    }


def view(s, uid):
    public = {key: value for key, value in s.items() if key not in ("inventories","campaign","manual_discards")}
    if "board" in s:
        empty = {id for id,p in s["board"].items() if p["owner"] is None
                 and regional_cards.can_depart(p) and p["special"] != "Святилище"}
        public["board"] = {
            id: dict(p, honor=province_honor(p), defense=province_defense(s, id, p, empty))
            for id, p in s["board"].items()
        }
    modern_loadouts = not s.get("stage") or s.get("clan_tokens", False)
    public["clan_guide"] = {
        "abilities": variants.ABILITIES,
        "loadouts": {clan: token_loadout(clan if modern_loadouts else None) for clan in CLANS},
        "upgrades": CLAN_TOKEN_UPGRADES if modern_loadouts else {},
    }
    if s.get("stage"):
        public["discard_piles"] = discard_piles(s, uid)
    if "campaign" in s:
        public["campaign"] = variants.campaign_view(s,uid)
    if "inventories" in s:
        public["hand"] = s["inventories"].get(uid, {}).get("hand", [])
        if uid in s["inventories"]:
            public["token_strengths"] = public["clan_guide"]["loadouts"][s["players"][uid]["clan"]]
    public["orders"] = [dict(o) if o["by"] == uid else
                        {key:o[key] for key in ("by","to","from","bonus","unit","power","faceup")
                         if key in o and (key not in ("unit", "power") or o.get("faceup"))}
                        for o in s.get("orders",[])]
    if s["phase"] == "playing" and s.get("stage") == "orders" and s.get("turn") == uid:
        public["placements"] = {target: placement_options(s, uid, target) for target in s["board"]}
    if s["phase"] == "finished":
        scores = Counter(dict.fromkeys(s["players"], 0))
        provinces = Counter()
        controlled = Counter()
        for p in s["board"].values():
            if p["special"] == "Пепел":
                continue
            if p["owner"]:
                provinces[p["owner"]] += 1
            if p["owner"]:
                scores[p["owner"]] += province_honor(p)
        for owner in variants.regions_owned(s["board"]).values():
            scores[owner] += 5
            controlled[owner] += 1
        if "campaign" in s:
            bonuses = variants.final_bonuses(s, LAND)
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

"""Clan abilities, cards and secret objectives for the web game."""
import secrets
from collections import defaultdict


ABILITIES = {
    "Краб": ("Береговые бастионы", "Укреплённые прибрежные провинции получают +1 к защите."),
    "Лев": ("Клещи", "Атака армиями из двух разных провинций получает +1 к общей силе."),
    "Дракон": ("Пограничная стража", "Провинция рядом со свободной землёй получает +1 к защите."),
    "Единорог": ("Стремительный марш", "Наземная атака из неукреплённой провинции на свободную землю получает +1 к общей силе."),
    "Скорпион": ("Двойная тень", "Два или больше синоби в одной атаке получают +1 к общей силе."),
    "Феникс": ("Золотое пламя", "Благословлённые приказы дают клану ещё +1 к общей силе в этой провинции."),
    "Журавль": ("Мирный договор", "В финале +1 очко за каждую свою мирную провинцию, до трёх очков."),
}

CARDS = {
    "scout": ("Дозор", "Тайно посмотрите один размещённый чужой приказ. Благословлённый приказ защищён."),
    "supply": ("Смена припасов", "Верните выбранный жетон в запас и возьмите другой. Блеф менять нельзя."),
    "ward": ("Временный заслон", "Одна ваша провинция получает +2 к защите до конца раунда."),
    "fortify": ("Каменная кладка", "Добавьте +1 к постоянному укреплению своей провинции."),
    "march": ("Знамя марша", "В этом раунде ваши армейские атаки получают +1 к общей силе на каждую цель."),
    "fleet": ("Прилив", "В этом раунде ваши морские атаки получают +1 к общей силе на каждую цель."),
}

REGION_CARDS = {
    "Краб": "fortify", "Лев": "march", "Дракон": "ward", "Единорог": "march",
    "Скорпион": "scout", "Феникс": "ward", "Журавль": "fortify",
    "Остров": "fleet", "Нейтральное побережье": "supply",
}

GOALS = {
    "coast": ("Линия прибоя", "Контролируйте не менее четырёх прибрежных провинций.", 4),
    "interior": ("Глубина материка", "Контролируйте не менее шести внутренних провинций вне пустынь.", 4),
    "capitals": ("Две печати", "Контролируйте не менее двух столиц.", 5),
    "island": ("Островная дуга", "Контролируйте две провинции острова.", 4),
    "mainland": ("Вольный берег", "Контролируйте две провинции нейтрального побережья.", 4),
    "desert": ("Тропа через пески", "Контролируйте обе пустынные провинции.", 4),
    "walls": ("Каменное кольцо", "Контролируйте четыре укреплённые провинции.", 4),
    "stars": ("Звёздный пояс", "Контролируйте три провинции с тремя звёздами.", 4),
    "reach": ("Широкая сеть", "Контролируйте провинции минимум в пяти непустынных регионах.", 4),
    "peace": ("Тихие гавани", "Контролируйте две мирные провинции, одна из которых прибрежная.", 4),
}


def new_campaign(players):
    deck = list(GOALS)
    secrets.SystemRandom().shuffle(deck)
    return {
        "players": {
            uid: {"options": deck[i:i+2], "goal": None, "cards": ["scout", "supply"]}
            for i, uid in zip(range(0, len(deck), 2), players)
        },
        "claimed": {},
        "wards": {},
        "events": [],
    }


def pick_goal(state, uid, goal):
    player = state["campaign"]["players"][uid]
    if player["goal"] is not None or goal not in player["options"]:
        raise ValueError("Выберите одну из предложенных тайных целей.")
    player["goal"] = goal


def order_choices(state, uid):
    return [
        {"index": i, "by": order["by"], "to": order["to"]}
        for i, order in enumerate(state["orders"])
        if order["by"] != uid and not order.get("bonus")
    ]


def play_card(state, uid, data):
    campaign = state["campaign"]
    player = campaign["players"][uid]
    card = data.get("card")
    if card not in player["cards"] or player.get("used_round") == state["round"]:
        raise ValueError("Выберите доступную карту. За раунд можно сыграть одну.")

    note = None
    if card == "scout":
        index = data.get("card_order")
        if type(index) is not int or not any(o["index"] == index for o in order_choices(state, uid)):
            raise ValueError("Выберите чужой приказ без благословения.")
        player["scout"] = dict(state["orders"][index])
    elif card == "supply":
        inventory = state["inventories"][uid]
        hand, bag = inventory["hand"], inventory["bag"]
        token = next((t for t in hand if t["id"] == data.get("token") and t["id"] != "blank"), None)
        if token is None or not bag:
            raise ValueError("Выберите жетон для обмена. В запасе должен остаться другой жетон.")
        hand[hand.index(token)] = bag.pop()
        bag.insert(0, token)
    elif card in ("ward", "fortify"):
        target = data.get("card_target")
        province = state["board"].get(target) if isinstance(target, str) else None
        if not province or province["owner"] != uid or province["special"]:
            raise ValueError("Выберите свою провинцию без особого статуса.")
        if card == "ward":
            campaign["wards"][target] = 2
        else:
            province["fort"] += 1
        note = target
    else:
        player["attack_card"] = card
    player["cards"].remove(card)
    player["used_round"] = state["round"]
    campaign["events"].append({"by": uid, "card": CARDS[card][0], "to": note})


def regions_owned(board):
    regions = defaultdict(set)
    for province in board.values():
        if not province.get("desert") and not province["region"].startswith("Тени") and province["special"] != "Пепел":
            regions[province["region"]].add(province["owner"])
    return {region: next(iter(owners)) for region, owners in regions.items() if len(owners) == 1 and None not in owners}


def award_regions(state):
    campaign = state["campaign"]
    for region, uid in regions_owned(state["board"]).items():
        if region in REGION_CARDS and region not in campaign["claimed"] and state["players"][uid]["active"]:
            campaign["claimed"][region] = uid
            campaign["players"][uid]["cards"].append(REGION_CARDS[region])


def reset_round(campaign):
    campaign["wards"].clear()
    campaign["events"] = []
    for player in campaign["players"].values():
        player.pop("scout", None)
        player.pop("attack_card", None)


def force_bonus(state, uid, orders, owner, source_forts):
    clan = state["players"][uid]["clan"]
    armies = {o["from"] for o in orders if o["unit"] == "Армия" and o["from"]}
    shinobi = sum(o["unit"] == "Синоби" for o in orders)
    bonus = 0
    if clan == "Лев" and uid != owner and len(armies) >= 2:
        bonus += 1
    if clan == "Единорог" and owner is None and any(not source_forts[a] for a in armies):
        bonus += 1
    if clan == "Скорпион" and uid != owner and shinobi >= 2:
        bonus += 1
    if clan == "Феникс" and any(o.get("bonus") for o in orders):
        bonus += 1
    card = state["campaign"]["players"][uid].get("attack_card")
    if uid != owner and (card == "march" and armies or card == "fleet" and any(o["from"] == "sea" for o in orders)):
        bonus += 1
    return bonus


def defense_bonus(state, uid, province, target, empty, land):
    bonus = state["campaign"]["wards"].get(target, 0)
    if uid is None:
        return bonus
    clan = state["players"][uid]["clan"]
    if clan == "Краб" and province["coast"] and province["fort"]:
        bonus += 1
    if clan == "Дракон" and any(frozenset((target, neighbor)) in land for neighbor in empty):
        bonus += 1
    return bonus


def goal_met(goal, owned):
    ordinary = [p for p in owned if not p.get("desert")]
    peace = [p for p in owned if p["special"] == "Мир"]
    return {
        "coast": sum(p["coast"] for p in ordinary) >= 4,
        "interior": sum(not p["coast"] for p in ordinary) >= 6,
        "capitals": sum(p["capital"] for p in owned) >= 2,
        "island": sum(p["region"] == "Остров" for p in owned) >= 2,
        "mainland": sum(p["region"] == "Нейтральное побережье" for p in owned) >= 2,
        "desert": sum(p.get("desert", False) for p in owned) >= 2,
        "walls": sum(p["fort"] > 0 for p in owned) >= 4,
        "stars": sum(p["value"] == 3 for p in owned) >= 3,
        "reach": len({p["region"] for p in ordinary}) >= 5,
        "peace": len(peace) >= 2 and any(p["coast"] for p in peace),
    }.get(goal, False)


def final_bonuses(state):
    result = {}
    for uid, player in state["campaign"]["players"].items():
        owned = [p for p in state["board"].values() if p["owner"] == uid and p["special"] != "Пепел"]
        goal = player["goal"]
        met = goal_met(goal, owned)
        clan = state["players"][uid]["clan"]
        result[uid] = {"goal": GOALS[goal][0] if goal else None, "met": met,
                       "goal_points": GOALS[goal][2] if met else 0,
                       "clan_points": min(3, sum(p["special"] == "Мир" for p in owned)) if clan == "Журавль" else 0}
    return result


def campaign_view(state, uid):
    campaign = state["campaign"]
    own = campaign["players"].get(uid)
    view = {"abilities": ABILITIES, "region_cards": {r: CARDS[c][0] for r, c in REGION_CARDS.items()},
            "claimed": dict(campaign["claimed"]), "wards": dict(campaign["wards"]), "events": list(campaign["events"])}
    if own is not None:
        view["goals"] = [
            {"id": goal, "name": GOALS[goal][0], "description": GOALS[goal][1], "points": GOALS[goal][2]}
            for goal in ([own["goal"]] if own["goal"] else own["options"])
        ]
        view["cards"] = [{"id": card, "name": CARDS[card][0], "description": CARDS[card][1]} for card in own["cards"]]
        view["card_used"] = own.get("used_round") == state["round"]
        view["scout"] = own.get("scout")
        view["scout_options"] = order_choices(state, uid)
    return view

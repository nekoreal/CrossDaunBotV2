"""Clan abilities, cards and secret objectives for the web game."""
import secrets
from collections import defaultdict
import campaign_rules
import regional_cards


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
    "scout": ("Разведка", "Тайно посмотрите один размещённый чужой приказ без благословения."),
    "shugenja": ("Сюгэндзю", "В начале своего хода вскройте для всех один чужой жетон без благословения на поле и сбросьте его. Блеф вернётся владельцу в следующем раунде. Карта одноразовая."),
    "first_player": ("Первый игрок", "Обменяйте один жетон из руки на жетон из запаса. Доступно один раз за раунд первому игроку в партиях от трёх участников."),
    "supply": ("Смена припасов", "Верните выбранный жетон в запас и возьмите другой. Блеф менять нельзя."),
    "ward": ("Временный заслон", "Одна ваша провинция получает +2 к защите до конца раунда."),
    "fortify": ("Каменная кладка", "Положите в свою провинцию жетон с +1 к защите и +1 к чести. Он заменяет предыдущий карточный бонус."),
    "honor": ("Подношение предкам", "Положите в свою провинцию жетон с +2 к чести. Он заменяет предыдущий карточный бонус."),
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
    "stars": ("Звёздный пояс", "Контролируйте три провинции с базовой честью 3.", 4),
    "reach": ("Широкая сеть", "Контролируйте провинции минимум в пяти непустынных регионах.", 4),
    "peace": ("Тихие гавани", "Контролируйте две мирные провинции, одна из которых прибрежная.", 4),
}


def new_campaign(players, first=None):
    deck = list(campaign_rules.GOALS if first is not None else GOALS)
    secrets.SystemRandom().shuffle(deck)
    campaign = {
        "players": {
            uid: {"options": deck[i:i+2], "goal": None, "cards": ["scout", "scout", "shugenja"]}
            for i, uid in zip(range(0, len(deck), 2), players)
        },
        "claimed": {},
        "region_cards": {**REGION_CARDS, "Феникс": "honor"},
        "wards": {},
        "events": [],
        "starting_cards_version": 2,
    }
    if first is not None:
        campaign.update(original_cards=True, region_cards=regional_cards.new_deck(),
                        spent_regions=[], initiative=campaign_rules.initiative_deck(players, first))
    return campaign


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


def first_player_card_available(state, uid, player):
    return (state["campaign"].get("starting_cards_version") == 2
            and len(state["players"]) >= 3 and state["first"] == uid
            and player.get("first_card_round") != state["round"])


def limited_to_one_per_round(campaign, card):
    if campaign.get("starting_cards_version") != 2:
        return True
    return card not in ("scout", "shugenja", "first_player")


def card_effect(campaign, reference):
    if reference.startswith("region:"):
        return campaign.get("region_cards", REGION_CARDS)[reference.removeprefix("region:")]
    return reference


def play_card(state, uid, data):
    campaign = state["campaign"]
    player = campaign["players"][uid]
    reference = data.get("card")
    if not isinstance(reference, str):
        raise ValueError("Выберите доступную карту.")
    if reference == "first_player":
        available = first_player_card_available(state, uid, player)
    else:
        available = reference in player["cards"] and (
            player.get("used_round") != state["round"]
            or not limited_to_one_per_round(campaign, card_effect(campaign, reference))
        )
    if not available:
        raise ValueError("Выберите доступную карту.")

    card = card_effect(campaign, reference)
    note = None
    removed = None
    animation = None
    if card in ("scout", "shugenja"):
        index = data.get("card_order")
        if type(index) is not int or not any(o["index"] == index for o in order_choices(state, uid)):
            raise ValueError("Выберите чужой приказ без благословения.")
        order = state["orders"][index]
        animation = {key: order[key] for key in ("by", "to", "from")}
        animation["index"] = index
        if card == "scout":
            private = dict(order)
            player.setdefault("scouted", []).append(private)
            player.setdefault("scout_replays", {})[str(len(state.get("activity", [])))] = private
        else:
            order = state["orders"].pop(index)
            state["orders_revision"] = state.get("orders_revision", 0) + 1
            note = order["to"]
            removed = {key: order[key] for key in ("by", "unit", "power")}
            if removed["unit"] != "Блеф":
                state.setdefault("manual_discards", []).append(dict(removed, revealed=True))
    elif card in ("supply", "first_player"):
        inventory = state["inventories"][uid]
        hand, bag = inventory["hand"], inventory["bag"]
        token = next((t for t in hand if t["id"] == data.get("token") and t["id"] != "blank"), None)
        if token is None or not bag:
            raise ValueError("Выберите жетон для обмена. В запасе должен остаться другой жетон.")
        hand[hand.index(token)] = bag.pop()
        bag.insert(0, token)
    elif card in ("ward", "fortify", "honor"):
        target = data.get("card_target")
        province = state["board"].get(target) if isinstance(target, str) else None
        if not province or province["owner"] != uid or province["special"]:
            raise ValueError("Выберите свою провинцию без особого статуса.")
        if card == "honor" and not honor_eligible(province):
            raise ValueError("Выберите провинцию, которая приносит честь.")
        if card == "ward":
            if target in campaign["wards"]:
                raise ValueError("В этой провинции уже действует временная защита.")
            campaign["wards"][target] = 2
        elif card == "fortify":
            province["card_bonus"] = {"honor": 1, "defense": 1}
        else:
            province["card_bonus"] = {"honor": 2, "defense": 0}
        note = target
    else:
        player["attack_card"] = card
    if card == "first_player":
        player["first_card_round"] = state["round"]
    else:
        player["cards"].remove(reference)
        if limited_to_one_per_round(campaign, card):
            player["used_round"] = state["round"]
    event = {"by": uid, "card": CARDS[card][0], "to": note,
             "effect": card, "description": CARDS[card][1]}
    if animation is not None:
        event["order_target"] = animation
    if removed is not None:
        event["removed"] = removed
    if reference.startswith("region:"):
        event["region"] = reference.removeprefix("region:")
    campaign["events"].append(event)


def honor_eligible(province):
    return not (province.get("desert") or province["region"].startswith("Тени")
                or province["special"] == "Пепел")


def regions_owned(board):
    regions = defaultdict(set)
    for province in board.values():
        if honor_eligible(province):
            regions[province["region"]].add(province["owner"])
    return {region: next(iter(owners)) for region, owners in regions.items() if len(owners) == 1 and None not in owners}


def award_regions(state):
    campaign = state["campaign"]
    if campaign.get("original_cards"):
        regional_cards.award(state)
        return
    for region, uid in regions_owned(state["board"]).items():
        if region in REGION_CARDS and region not in campaign["claimed"] and state["players"][uid]["active"]:
            campaign["claimed"][region] = uid
            campaign["players"][uid]["cards"].append("region:"+region)


def reset_round(campaign):
    campaign["wards"].clear()
    campaign["events"] = []
    for player in campaign["players"].values():
        player.pop("scout", None)
        player.pop("scouted", None)
        player.pop("attack_card", None)
        player.pop("spy", None)
        player.pop("bluff_blocked", None)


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
    if clan == "Краб" and regional_cards.is_coastal(province) and (province["fort"] or province.get("card_bonus", {}).get("defense")):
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
        "walls": sum(bool(p["fort"] or p.get("card_bonus", {}).get("defense")) for p in owned) >= 4,
        "stars": sum(p["value"] == 3 for p in owned) >= 3,
        "reach": len({p["region"] for p in ordinary}) >= 5,
        "peace": len(peace) >= 2 and any(p["coast"] for p in peace),
    }.get(goal, False)


def final_bonuses(state, land=()):
    result = {}
    original = state["campaign"].get("original_cards")
    goals = campaign_rules.GOALS if original else GOALS
    for uid, player in state["campaign"]["players"].items():
        owned = [p for p in state["board"].values() if p["owner"] == uid and p["special"] != "Пепел"]
        goal = player["goal"]
        met = (campaign_rules.goal_met(goal, uid, state["board"], land, state["players"])
               if original else goal_met(goal, owned))
        clan = state["players"][uid]["clan"]
        result[uid] = {"goal": goals[goal][0] if goal else None, "met": met,
                       "goal_points": goals[goal][2] if met else 0,
                       "clan_points": min(3, sum(p["special"] == "Мир" for p in owned)) if clan == "Журавль" else 0}
    return result


def card_region(campaign, uid, reference):
    if reference.startswith("region:"):
        return reference.removeprefix("region:")
    if reference in ("scout", "shugenja", "first_player", "supply"):
        return None
    effects = campaign.get("region_cards", REGION_CARDS)
    matches = [region for region, owner in campaign["claimed"].items()
               if owner == uid and effects.get(region) == reference]
    return matches[0] if len(matches) == 1 else None


def public_hands(campaign):
    hands = {}
    for uid, player in campaign["players"].items():
        references = player["cards"]
        counts = defaultdict(int)
        for reference in references:
            region = card_region(campaign, uid, reference)
            if region:
                counts[region] += 1
        hands[uid] = {"scout": references.count("scout"), "shugenja": references.count("shugenja"),
                      "regions": dict(counts)}
    return hands


def campaign_view(state, uid):
    campaign = state["campaign"]
    own = campaign["players"].get(uid)
    original = campaign.get("original_cards")
    goals = campaign_rules.GOALS if original else GOALS
    view = {"abilities": ABILITIES, "public_hands": public_hands(campaign),
            "claimed": dict(campaign["claimed"]), "wards": dict(campaign["wards"]), "events": list(campaign["events"])}
    if original:
        view["spent_regions"] = list(campaign["spent_regions"])
    if own is not None:
        view["goals"] = [
            {"id": goal, "name": goals[goal][0], "description": goals[goal][1], "points": goals[goal][2]}
            for goal in ([own["goal"]] if own["goal"] else own["options"])
        ]
        used = own.get("used_round") == state["round"]
        cards = list(own["cards"])
        if state["stage"] == "orders" and first_player_card_available(state, uid, own):
            cards.append("first_player")
        pending = campaign.get("pending_card", {}).get("by") == uid
        if pending:
            cards.append("dark_finish")
        view["cards"] = []
        for reference in dict.fromkeys(cards):
            effect = card_effect(campaign, reference)
            if original and effect in regional_cards.NAMES:
                region = reference.removeprefix("region:") if reference.startswith("region:") else None
                stage = "orders" if region is None or effect in regional_cards.SHADOW_CARDS else "upkeep"
                name, description = regional_cards.NAMES[effect]
                view["cards"].append(dict(id=reference, effect=effect, name=name, description=description,
                                          count=1, playable=not pending or effect == "dark_finish",
                                          stage=stage, wizard=True, region=region))
                continue
            card = {"id":reference, "effect":effect, "name":CARDS[effect][0], "description":CARDS[effect][1],
                    "count":cards.count(reference), "playable":not used or not limited_to_one_per_round(campaign,effect)}
            region = card_region(campaign, uid, reference)
            if region:
                card["region"] = region
            view["cards"].append(card)
        view["scouted"] = own.get("scouted", [own["scout"]] if own.get("scout") else [])
        view["scout_replays"] = own.get("scout_replays", {})
        view["scout_options"] = order_choices(state, uid)
        if original:
            view["spy"] = own.get("spy")
            view["bluff_blocked"] = own.get("bluff_blocked", False)
            view["pending_card"] = pending
    return view

"""Regional card mechanics, adapted to the local game board."""
import secrets
from collections import Counter


REGION_DECKS = {
    "Краб": ("veteran", "harbor"),
    "Скорпион": ("spies", "uprising"),
    "Нейтральное побережье": ("harvest", "levies"),
    "Остров": ("trade", "pirates"),
    "Феникс": ("kami", "restore_land"),
    "Журавль": ("envoy", "honor_pair"),
    "Единорог": ("exchange", "recruits"),
    "Лев": ("battlefield", "honor_four"),
    "Дракон": ("unity", "shrine"),
    "Северная пустыня": ("dark_favors", "purge"),
    "Южная пустыня": ("inspire_fear", "revive"),
}
SHADOW_CARDS = frozenset(("dark_favors", "purge", "inspire_fear", "revive"))
NAMES = {
    "veteran": ("Возвращение ветерана", "Верните из своего сброса армию, флот или синоби в руку. Один жетон из руки отправьте в сброс или в запас."),
    "harbor": ("Новая гавань", "Постройте гавань во внутренней провинции. Флот сможет защищать её и атаковать через её границы."),
    "spies": ("Тайные осведомители", "Посмотрите руку соперника. Он теряет возможность ставить жетон блефа в этом раунде."),
    "uprising": ("Разрыв перемирия", "Снимите с провинции жетон мира. Если провинция ваша, добавьте два открытых жетона контроля."),
    "harvest": ("Запасы с побережья", "Добавьте два открытых жетона контроля в одну свою провинцию."),
    "levies": ("Три гарнизона", "Выберите три разные провинции вне пустынь и положите в каждую жетон с +1 к защите и +1 к чести."),
    "trade": ("Богатая пристань", "Дайте одной провинции вне пустынь жетон с +2 к чести."),
    "pirates": ("Налёт с моря", "Выжгите одну провинцию. Если она ваша, добавьте три открытых жетона контроля в другую свою провинцию, если она есть."),
    "kami": ("Дозор духов", "Положите в одну провинцию вне пустынь жетон с +2 к защите и +1 к чести."),
    "restore_land": ("Земля после пожара", "Уберите выжженную землю и займите провинцию с одним открытым и одним закрытым жетоном контроля."),
    "envoy": ("Посланники мира", "Положите в провинцию жетон мира. Если она принадлежит сопернику, добавьте два открытых жетона контроля в свою провинцию, если она есть."),
    "honor_pair": ("Две почести", "Две разные провинции вне пустынь получают по жетону с +1 к чести."),
    "exchange": ("Обмен владениями", "Обменяйте свою провинцию на провинцию соперника. Все жетоны контроля меняются местами вместе со своей стороной."),
    "recruits": ("Сбор пехоты", "Верните две армии из своего сброса в руку. Два старых жетона из руки отправьте в сброс или в запас."),
    "battlefield": ("Поле поединков", "Отметьте провинцию полем битвы. В ней запрещены мир и выжженная земля."),
    "honor_four": ("Четыре почести", "Замените базовую честь провинции вне пустынь числом 4. Жетоны контроля продолжают приносить честь."),
    "unity": ("Общий дозор", "Добавьте по одному открытому жетону контроля в две разные свои провинции."),
    "shrine": ("Храмовая обитель", "Святилище защищает провинцию от атак. Её владелец может атаковать из неё."),
    "dark_favors": ("Плата за знание", "Снимите свой жетон контроля вне пустынь. Посмотрите до четырёх жетонов на поле и вскройте и сбросьте один из просмотренных."),
    "purge": ("Двойной удар", "Потратьте ход, сбросив свой жетон из руки. Вскройте и сбросьте два жетона на поле."),
    "inspire_fear": ("Страх на границе", "Снимите свой жетон контроля вне пустынь и уберите до двух особых жетонов с поля."),
    "revive": ("Возвращённый приказ", "Снимите свой жетон контроля вне пустынь. Разыграйте приказ из своего сброса в открытую. Затем сделайте обычный ход."),
    "first_player": ("Первый игрок", "Тайно посмотрите один жетон на поле и верните его в запас владельца. Блеф остаётся вне игры до следующего раунда."),
    "dark_finish": ("Плата за знание", "Выберите один из просмотренных жетонов для открытого сброса."),
}

UNREPLACEABLE = {"Мир", "Пепел"}
FIGHTERS = {"Армия", "Флот", "Синоби"}


def new_deck():
    return {region: secrets.choice(pair) for region,pair in REGION_DECKS.items()}


def owners(board):
    grouped = {region: set() for region in REGION_DECKS}
    for province in board.values():
        if province["special"] != "Пепел" and province["region"] in grouped:
            grouped[province["region"]].add(province["owner"])
    return {region: next(iter(clans)) for region,clans in grouped.items() if len(clans) == 1 and None not in clans}


def award(state):
    campaign = state["campaign"]
    claimed = campaign["claimed"]
    current = owners(state["board"])
    for region in campaign["region_cards"]:
        if region in campaign["spent_regions"]:
            continue
        previous, owner = claimed.get(region), current.get(region)
        if owner is not None and not state["players"][owner]["active"]:
            owner = None
        if previous == owner:
            continue
        reference = f"region:{region}"
        if previous is not None:
            campaign["players"][previous]["cards"].remove(reference)
            del claimed[region]
        if owner is not None:
            campaign["players"][owner]["cards"].append(reference)
            claimed[region] = owner


def discard_key(token):
    return f"{token['unit']}:{token['power']}"


def drafted_token(key):
    unit, power = key.rsplit(":", 1)
    return {"id": secrets.token_hex(8), "unit": unit, "power": int(power)}


def remove_control(province):
    if province["fort"]:
        province["fort"] -= 1
    elif province.get("control_down", 1) > 1:
        province["control_down"] -= 1
    else:
        province["owner"] = None
        province.pop("control_down", None)


def replace_special(province, special="", bonus=None):
    province["special"] = special
    province.pop("card_bonus", None)
    if bonus is not None:
        province["card_bonus"] = bonus
    if special == "Пепел":
        province.update(owner=None, fort=0)
        province.pop("control_down", None)


def is_coastal(province):
    return province["coast"] or province["special"] == "Гавань"


def can_depart(province):
    return province["special"] not in UNREPLACEABLE


def order_public(order):
    return {key: order[key] for key in ("by", "unit", "power", "to")}


def choices(kind, prompt, options):
    return {"kind": kind, "prompt": prompt, "options": list(options)}


def steps(state, uid, effect, discards, placement_options):
    board = state["board"]
    hand = state["inventories"][uid]["hand"]
    orders = state["orders"]

    def provinces(prompt, allowed, excluded=()):
        return choices("province", prompt, ((key, p["name"]) for key,p in board.items()
                                             if key not in excluded and allowed(p)))

    def order_targets(prompt, allowed=lambda order: True, excluded=(), reveal=False, included=None):
        labels = []
        for i, order in enumerate(orders):
            if i in excluded or (included is not None and i not in included) or order.get("bonus") or not allowed(order):
                continue
            player = state["players"][order["by"]]["clan"]
            label = f"{player} · {board[order['to']]['name']}"
            if reveal or order.get("faceup") or order["by"] == uid:
                label += f" · {order['unit']} {order['power'] or ''}".rstrip()
            labels.append((str(i), label))
        return choices("order", prompt, labels)

    def hand_tokens(prompt, excluded=(), bluff=False):
        return choices("hand", prompt, ((t["id"], f"{t['unit']} {t['power'] or ''}".rstrip()) for t in hand
                                        if t["id"] not in excluded and (bluff or t["unit"] != "Блеф")))

    def discarded_tokens(prompt, allowed, used=None):
        used = used or Counter()
        return choices("list", prompt, ((discard_key(t), f"{t['unit']} {t['power'] or ''}".rstrip())
                                        for t in discards if allowed(t) and t["count"] > used[discard_key(t)]))

    def can_replace(p):
        return p["special"] not in UNREPLACEABLE

    def non_shadow(p):
        return can_replace(p) and not p.get("desert", False)

    def controlled(p):
        return p["owner"] == uid

    def owned_target(prompt, excluded=()):
        return provinces(prompt, controlled, excluded)

    if effect in ("trade", "kami", "honor_four"):
        yield provinces("Выберите провинцию вне пустынь", non_shadow)
    elif effect in ("levies", "honor_pair", "unity"):
        used = []
        count = 3 if effect == "levies" else 2
        allowed = controlled if effect == "unity" else non_shadow
        if sum(allowed(p) for p in board.values()) < count:
            yield choices("province", f"Нужно доступных провинций: {count}", [])
        for i in range(count):
            used.append((yield provinces(f"Выберите провинцию {i+1} из {count}", allowed, used)))
    elif effect == "harvest":
        yield owned_target("Выберите свою провинцию")
    elif effect == "exchange":
        yield owned_target("Выберите свою провинцию")
        yield provinces("Выберите провинцию соперника", lambda p: p["owner"] not in (uid, None))
    elif effect == "harbor":
        yield provinces("Выберите внутреннюю провинцию", lambda p: can_replace(p) and not p["coast"])
    elif effect in ("battlefield", "shrine"):
        yield provinces("Выберите провинцию", can_replace)
    elif effect in ("pirates", "envoy"):
        target = yield provinces("Выберите провинцию", lambda p: can_replace(p) and p["special"] != "Поле битвы")
        owner = board[target]["owner"]
        bonus = (effect == "pirates" and owner == uid) or (effect == "envoy" and owner not in (None, uid))
        if bonus and any(key != target and controlled(p) for key,p in board.items()):
            yield owned_target("Выберите провинцию для бонуса", (target,))
    elif effect == "restore_land":
        yield provinces("Выберите выжженную провинцию", lambda p: p["special"] == "Пепел")
    elif effect == "uprising":
        yield provinces("Выберите провинцию с жетоном мира", lambda p: p["special"] == "Мир")
    elif effect == "spies":
        yield choices("list", "Чью руку посмотреть?", ((key, player["name"]) for key,player in state["players"].items()
                                                       if key != uid and player["active"]))
    elif effect in ("veteran", "recruits"):
        used, returned = Counter(), []
        count = 1 if effect == "veteran" else 2
        allowed = FIGHTERS if count == 1 else {"Армия"}
        if sum(t["count"] for t in discards if t["unit"] in allowed) < count:
            yield choices("list", "В сбросе недостаточно подходящих жетонов", [])
        recovered = []
        for i in range(count):
            key = yield discarded_tokens(f"Выберите жетон из сброса ({i+1}/{count})", lambda t: t["unit"] in allowed, used)
            used[key] += 1
            unit, power = key.rsplit(":", 1)
            recovered.append((f"recovered:{i}", f"{unit} {power} · из сброса"))
        for i in range(count):
            step = hand_tokens(f"Выберите заменяемый жетон в руке ({i+1}/{count})", returned)
            step["options"].extend((key, label) for key,label in recovered if key not in returned)
            returned.append((yield step))
            yield choices("list", "Куда вернуть жетон?", (("discard", "В открытый сброс"), ("bag", "В личный запас")))
    elif effect in ("first_player", "dark_finish"):
        if effect == "dark_finish":
            allowed = set(state["campaign"]["pending_card"]["orders"])
            yield order_targets("Выберите приказ для открытого сброса", reveal=True, included=allowed)
        else:
            yield order_targets("Выберите жетон на поле")
    elif effect == "purge":
        if len(order_targets("")["options"]) < 2:
            yield choices("order", "На поле нужны два незащищённых жетона", [])
        yield hand_tokens("Сбросьте один жетон из руки", bluff=True)
        first = yield order_targets("Выберите первый приказ")
        yield order_targets("Выберите второй приказ", excluded=(int(first),))
    elif effect in ("inspire_fear", "dark_favors", "revive"):
        if effect == "dark_favors" and not order_targets("")["options"]:
            yield choices("order", "На поле нужен хотя бы один незащищённый жетон", [])
        sacrifice = yield provinces("Выберите свой жетон контроля для жертвы",
                                    lambda p: controlled(p) and not p.get("desert", False))
        if effect == "inspire_fear":
            taken = []
            for i in range(2):
                step = provinces(f"Снимите особый жетон ({i+1}/2)", lambda p: p["special"] or p.get("card_bonus"), taken)
                step["options"].append(("-", "Закончить"))
                key = yield step
                if key == "-":
                    break
                taken.append(key)
        elif effect == "dark_favors":
            taken = []
            for i in range(4):
                step = order_targets(f"Выберите приказ для просмотра ({i+1}/4)", excluded=taken)
                if taken:
                    step["options"].append(("-", "Посмотреть выбранные"))
                key = yield step
                if key == "-":
                    break
                taken.append(int(key))
        else:
            projected = dict(state, board={**board, sacrifice: dict(board[sacrifice])})
            remove_control(projected["board"][sacrifice])
            slots = {key: placement_options(projected, uid, key) for key in board}
            blessing_targets = order_targets("Выберите свой приказ для благословения",
                lambda order: order["by"] == uid and order["unit"] in FIGHTERS and not order.get("faceup"))
            valid_units = {unit for choices_by_source in slots.values() for units in choices_by_source.values() for unit in units}
            if blessing_targets["options"]:
                valid_units.add("Благословение")
            token = yield discarded_tokens("Выберите приказ из своего сброса", lambda t: t["unit"] in valid_units)
            unit = token.rsplit(":", 1)[0]
            if unit == "Благословение":
                yield blessing_targets
            else:
                options = ((f"{to}|{origin}", board[to]["name"] + (
                    " · из моря" if origin == "sea" else "" if origin == "center" else f" · от {board[origin]['name']}"
                )) for to, choices_by_source in slots.items() for origin, units in choices_by_source.items() if unit in units)
                yield choices("placement", "Выберите место для открытого приказа", options)


def next_choice(state, uid, effect, values, discards, placement_options):
    if not isinstance(values, list) or len(values) > 8:
        raise ValueError("Некорректный выбор целей.")
    sequence = steps(state, uid, effect, discards, placement_options)
    step = next(sequence, None)
    for value in values:
        if step is None or not isinstance(value, str) or value not in dict(step["options"]):
            raise ValueError("Цель больше недоступна. Начните выбор заново.")
        step = next_value(sequence, value)
    return step


def next_value(sequence, value):
    try:
        return sequence.send(value)
    except StopIteration:
        return None


def discard_token(state, uid, token, revealed=True):
    if token["unit"] != "Блеф":
        state.setdefault("manual_discards", []).append({
            "by": uid, "unit": token["unit"], "power": token["power"], "revealed": revealed,
        })


def remove_orders(state, indices):
    removed = [state["orders"][i] for i in indices]
    for i in sorted(indices, reverse=True):
        del state["orders"][i]
    state["orders_revision"] = state.get("orders_revision", 0) + 1
    return removed


def take_hand_token(state, uid, token_id):
    hand = state["inventories"][uid]["hand"]
    return hand.pop(next(i for i,t in enumerate(hand) if t["id"] == token_id))


def recover_discard(state, uid, key):
    recovered = state["campaign"]["players"][uid].setdefault("recovered", {})
    recovered[key] = recovered.get(key, 0) + 1
    return drafted_token(key)


def apply(state, uid, effect, selected):
    board = state["board"]
    campaign = state["campaign"]
    player = campaign["players"][uid]
    event = {"by": uid, "card": NAMES[effect][0], "to": None,
             "effect": effect, "description": NAMES[effect][1]}
    bonus = {
        "trade": {"honor": 2}, "kami": {"honor": 1, "defense": 2}, "honor_four": {"base_honor": 4},
        "levies": {"honor": 1, "defense": 1}, "honor_pair": {"honor": 1},
    }
    if effect in bonus:
        for target in selected:
            replace_special(board[target], bonus=bonus[effect].copy())
        event["to"] = selected[0]
    elif effect in ("harbor", "battlefield", "shrine"):
        kind = {"harbor": "Гавань", "battlefield": "Поле битвы", "shrine": "Святилище"}[effect]
        replace_special(board[selected[0]], kind)
        event["to"] = selected[0]
    elif effect in ("harvest", "unity"):
        for target in selected:
            board[target]["fort"] += 2 if effect == "harvest" else 1
        event["to"] = selected[0]
    elif effect in ("pirates", "envoy"):
        replace_special(board[selected[0]], "Пепел" if effect == "pirates" else "Мир")
        if len(selected) == 2:
            board[selected[1]]["fort"] += 3 if effect == "pirates" else 2
        event["to"] = selected[0]
    elif effect == "uprising":
        province = board[selected[0]]
        replace_special(province)
        if province["owner"] == uid:
            province["fort"] += 2
        event["to"] = selected[0]
    elif effect == "restore_land":
        province = board[selected[0]]
        replace_special(province)
        province.update(owner=uid, fort=1, control_down=1)
        event["to"] = selected[0]
    elif effect == "exchange":
        a,b = (board[key] for key in selected)
        for field in ("owner", "fort", "control_down"):
            a[field], b[field] = b.get(field, 1), a.get(field, 1)
        event["to"] = selected[1]
    elif effect == "spies":
        opponent = selected[0]
        player["spy"] = {"by": opponent, "tokens": [
            {"unit": t["unit"], "power": t["power"]} for t in state["inventories"][opponent]["hand"]
        ]}
        campaign["players"][opponent]["bluff_blocked"] = True
        event["target_player"] = opponent
    elif effect in ("veteran", "recruits"):
        count = 1 if effect == "veteran" else 2
        inventory = state["inventories"][uid]
        recovered = [recover_discard(state, uid, key) for key in selected[:count]]
        inventory["hand"].extend(recovered)
        for key, destination in zip(selected[count::2], selected[count+1::2]):
            if key.startswith("recovered:"):
                key = recovered[int(key.removeprefix("recovered:"))]["id"]
            token = take_hand_token(state, uid, key)
            if destination == "bag":
                inventory["bag"].append(token)
            else:
                discard_token(state, uid, token)
        secrets.SystemRandom().shuffle(inventory["bag"])
    elif effect == "first_player":
        order, = remove_orders(state, [int(selected[0])])
        player.setdefault("scouted", []).append(dict(order, via=NAMES[effect][0]))
        if order["unit"] != "Блеф":
            bag = state["inventories"][order["by"]]["bag"]
            bag.append({"id": order.get("token_id") or secrets.token_hex(8), "unit": order["unit"], "power": order["power"]})
            secrets.SystemRandom().shuffle(bag)
        event["to"] = order["to"]
    elif effect in ("purge", "dark_finish"):
        if effect == "purge":
            discard_token(state, uid, take_hand_token(state, uid, selected[0]))
        else:
            campaign.pop("pending_card")
        orders = remove_orders(state, [int(i) for i in (selected[1:] if effect == "purge" else selected)])
        for order in orders:
            discard_token(state, order["by"], order)
        event["to"] = orders[0]["to"]
        event["removed"] = order_public(orders[0])
        if len(orders) > 1:
            event["second_removed"] = order_public(orders[1])
    else:
        sacrifice = selected[0]
        remove_control(board[sacrifice])
        event["to"] = sacrifice
        if effect == "inspire_fear":
            for target in selected[1:]:
                if target != "-":
                    replace_special(board[target])
        elif effect == "dark_favors":
            indices = [int(i) for i in selected[1:] if i != "-"]
            campaign["pending_card"] = {"by": uid, "orders": indices}
            player.setdefault("scouted", []).extend(dict(state["orders"][i], via=NAMES[effect][0]) for i in indices)
        elif effect == "revive":
            token = recover_discard(state, uid, selected[1])
            if token["unit"] == "Благословение":
                target = state["orders"][int(selected[2])]
                target["bonus"] = token["power"]
                target["power"] += token["power"]
            else:
                to, origin = selected[2].split("|")
                state["orders"].append({
                    "by": uid, "unit": token["unit"], "power": token["power"], "token_id": token["id"],
                    "from": "" if origin == "center" else origin, "to": to, "faceup": True,
                })
    return event

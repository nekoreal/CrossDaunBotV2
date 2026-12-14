"""Secret objectives and initiative for the regional campaign."""
import secrets


CLAN_GOALS = {
    "crab_post": ("Восточный бастион", "Краб", 5),
    "lion_plains": ("Львиный рубеж", "Лев", 7),
    "dragon_wall": ("Крепости перевала", "Дракон", 6),
    "unicorn_court": ("Степной двор", "Единорог", 6),
    "scorpion_nest": ("Земли тайного совета", "Скорпион", 7),
    "phoenix_library": ("Хранилище свитков", "Феникс", 7),
    "crane_rice": ("Рисовые поля Журавля", "Журавль", 6),
}
GOALS = {
    key: (name, f"Удерживайте столицу клана «{clan}» или любые две его провинции.", points)
    for key, (name, clan, points) in CLAN_GOALS.items()
} | {
    "connected_realm": ("Дорога через три края", "Удерживайте цепь из шести разных соседних провинций в трёх регионах.", 10),
    "fewest_provinces": ("Скромный удел", "Удерживайте меньше провинций, чем любой соперник. Ничья засчитывается.", 10),
    "seven_regions": ("Влияние на семи землях", "Удерживайте хотя бы по одной провинции в семи разных регионах.", 10),
    "six_ports": ("Шесть причалов", "Удерживайте не менее шести прибрежных провинций.", 10),
    "two_deserts": ("Оба края пустыни", "Удерживайте обе пустынные провинции.", 3),
}

NEUTRAL_INITIATIVE = {
    "territory_cards": "Владелец наибольшего числа карт регионов",
    "provinces": "Владелец наибольшего числа провинций",
    "control_tokens": "Владелец наибольшего числа жетонов контроля",
}


def initiative_deck(players, first):
    remaining = [{"clan": uid} for uid in players if uid != first]
    random = secrets.SystemRandom()
    remaining += [{"neutral": name} for name in random.sample(list(NEUTRAL_INITIATIVE), 4-len(remaining))]
    random.shuffle(remaining)
    return remaining


def choose_first(state, active):
    campaign = state["campaign"]
    card = campaign["initiative"].pop(0)
    current = state["first"]
    if "clan" in card and card["clan"] in active:
        uid = card["clan"]
        return uid, f"Инициатива клана «{state['players'][uid]['clan']}»"

    seats = list(state["players"])
    start = seats.index(current)
    reverse_order = [seats[(start-i) % len(seats)] for i in range(1,len(seats)+1)]
    if "neutral" not in card:
        return next(uid for uid in reverse_order if uid in active), "Инициатива покинувшего партию клана"

    kind = card["neutral"]
    scores = dict.fromkeys(active, 0)
    if kind == "territory_cards":
        for owner in campaign["claimed"].values():
            if owner in scores:
                scores[owner] += 1
    else:
        for province in state["board"].values():
            if province["owner"] in scores:
                scores[province["owner"]] += (1 if kind == "provinces" else
                                              province.get("control_down", 1) + province["fort"])
    highest = max(scores.values())
    return next(uid for uid in reverse_order if scores.get(uid) == highest), NEUTRAL_INITIATIVE[kind]


def goal_met(goal, uid, board, land, players):
    owned = {key: p for key,p in board.items() if p["owner"] == uid}
    if goal in CLAN_GOALS:
        clan = CLAN_GOALS[goal][1]
        provinces = [p for p in owned.values() if p["region"] == clan]
        return len(provinces) >= 2 or any(p["capital"] for p in provinces)
    if goal == "fewest_provinces":
        counts = {player: 0 for player in players}
        for province in board.values():
            if province["owner"] in counts:
                counts[province["owner"]] += 1
        return len(owned) == min(counts.values())
    if goal == "seven_regions":
        return len({p["region"] for p in owned.values()}) >= 7
    if goal == "six_ports":
        return sum(p["coast"] or p["special"] == "Гавань" for p in owned.values()) >= 6
    if goal == "two_deserts":
        return sum(p.get("desert", False) for p in owned.values()) >= 2
    if goal != "connected_realm":
        return False

    def extends_to_goal(last, visited, regions):
        if len(visited) == 6:
            return len(regions) == 3
        return any(extends_to_goal(neighbor, visited | {neighbor}, regions | {province["region"]})
                   for neighbor,province in owned.items()
                   if neighbor not in visited and frozenset((last, neighbor)) in land
                   and len(regions | {province["region"]}) <= 3)

    return any(extends_to_goal(key, {key}, {p["region"]}) for key,p in owned.items())

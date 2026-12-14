import unittest

import game
import variants


def new_game():
    state = {
        "phase": "playing",
        "players": {
            "first": {"clan": "Краб", "active": True},
            "second": {"clan": "Лев", "active": True},
        },
    }
    game.begin(state, original_cards=False)
    return state


class GameRegressions(unittest.TestCase):
    def test_clan_guide_is_public_even_before_start_without_inventories(self):
        state = {"phase": "waiting", "players": {}, "board": {}}
        guide = game.view(state, "observer")
        self.assertEqual(set(guide["clan_guide"]["abilities"]), set(game.CLANS))
        self.assertEqual(guide["clan_guide"]["loadouts"]["Феникс"]["Армия"], game.TOKEN_STRENGTHS["Армия"])
        self.assertNotIn("hand", guide)
        self.assertNotIn("campaign", guide)
        observer = game.view(new_game(), "observer")
        self.assertNotIn("cards", observer["campaign"])
        self.assertEqual(observer["hand"], [])

    def test_clan_loadouts_match_the_actual_inventory_and_legacy_tables(self):
        state = new_game()
        lineups = game.view(state, "observer")["clan_guide"]["loadouts"]
        self.assertEqual(len({tuple(lineup.items()) for lineup in lineups.values()}), len(game.CLANS))
        for uid, inventory in state["inventories"].items():
            clan = state["players"][uid]["clan"]
            tokens = inventory["bag"] + inventory["hand"]
            self.assertEqual(len(tokens), 28)
            for unit, expected in lineups[clan].items():
                self.assertEqual(sorted(t["power"] for t in tokens if t["unit"] == unit), list(expected))
        state.pop("clan_tokens")
        self.assertEqual(game.view(state, "observer")["clan_guide"]["loadouts"]["Краб"], game.TOKEN_REFERENCE)

    def test_discard_visibility_and_revealed_token_strengths(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 2, "second": 2})
        state["inventories"]["first"]["hand"].append({"id": "test", "unit": "Флот", "power": 2})
        game.move(state, "first", {"step":[1,"orders",2], "discard":True, "token":"test"})
        first_discard = [{"unit":"Флот", "power":2, "count":1}]
        self.assertEqual(game.view(state, "first")["discard_piles"]["first"], first_discard)
        opponent = game.view(state, "second")
        self.assertEqual(opponent["discard_piles"]["first"], [])
        self.assertNotIn("manual_discards", opponent)
        state["orders"] = [
            {"by":"first", "to":"11", "from":"", "unit":"Блеф", "power":0},
            {"by":"first", "to":"11", "from":"", "unit":"Флот", "power":6, "bonus":3, "feint":True},
        ]
        game.resolve(state)
        revealed = game.view(state, "second")["discard_piles"]["first"]
        self.assertEqual(revealed, [
            {"unit":"Благословение", "power":3, "count":1},
            *first_discard,
            {"unit":"Флот", "power":3, "count":1},
        ])

    def test_setup_skips_both_desert_provinces_but_allows_neutral_land(self):
        state = new_game()
        state.update(stage="setup", turn="first", remaining={"first": 11, "second": 11})
        step = [1, "setup", 11]
        deserts = [key for key, province in state["board"].items() if province["desert"]]
        self.assertEqual(len(deserts), 2)
        for key in deserts:
            with self.subTest(province=key), self.assertRaisesRegex(ValueError, "Пустынные земли"):
                game.move(state, "first", {"step": step, "to": key})
            self.assertIsNone(state["board"][key]["owner"])
            self.assertEqual(state["remaining"]["first"], 11)
            self.assertEqual(state["turn"], "first")
        game.move(state, "first", {"step": step, "to": "28"})
        self.assertEqual(state["board"]["28"]["owner"], "first")
        self.assertEqual(state["turn"], "second")

    def test_starting_cards_show_counts_and_recon_stays_private(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 5, "second": 5})
        self.assertEqual(
            {card["id"]: card["count"] for card in game.view(state, "first")["campaign"]["cards"]},
            {"scout": 2, "shugenja": 1},
        )
        self.assertNotIn("token_strengths", game.view(state, "observer"))
        state["orders"] = [
            {"to": "11", "from": "", "by": "second", "unit": "Армия", "power": 3},
            {"to": "12", "from": "", "by": "second", "unit": "Синоби", "power": 2},
        ]
        step = [1, "orders", 5]
        for index in range(2):
            game.move(state, "first", {"step": step, "card": "scout", "card_order": index})
        own = game.view(state, "first")["campaign"]
        self.assertEqual([order["power"] for order in own["scouted"]], [3, 2])
        self.assertEqual(own["scout_replays"]["0"]["power"], 3)
        self.assertEqual(own["scout_replays"]["1"]["power"], 2)
        observer = game.view(state, "observer")
        self.assertEqual(observer["activity"][0]["order_target"],
                         {"index": 0, "by": "second", "to": "11", "from": ""})
        self.assertNotIn("scout_replays", observer["campaign"])
        self.assertEqual(game.view(state, "second")["campaign"]["scout_replays"], {})
        with self.assertRaises(ValueError):
            game.acknowledge_scout(state, "second", 0)
        game.acknowledge_scout(state, "first", 0)
        self.assertTrue(game.view(state, "second")["activity"][0]["seen"])
        self.assertNotIn("seen", state["activity"][1])
        self.assertEqual(game.view(state, "second")["campaign"]["scouted"], [])
        self.assertNotIn("scouted", game.view(state, "observer")["campaign"])
        self.assertNotIn("first_player", [card["id"] for card in own["cards"]])
        self.assertEqual(state["remaining"]["first"], 5)

    def test_shugenja_reveals_and_removes_only_an_unblessed_opponent_order(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 5, "second": 5})
        state["orders"] = [
            {"by": "second", "to": "11", "from": "", "unit": "Синоби", "power": 4},
            {"by": "second", "to": "14", "from": "", "unit": "Армия", "power": 3, "bonus": 1},
            {"by": "first", "to": "11", "from": "", "unit": "Блеф", "power": 0},
            {"by": "second", "to": "10", "from": "sea", "unit": "Флот", "power": 3},
        ]
        step = [1, "orders", 5]
        move = {"step": step, "card": "shugenja", "card_order": 0}
        for invalid in (1, 2, -1):
            with self.assertRaisesRegex(ValueError, "без благословения"):
                game.move(state, "first", dict(move, card_order=invalid))
        game.move(state, "first", move)
        self.assertEqual(state["turn"], "first")
        self.assertEqual(state["remaining"]["first"], 5)
        self.assertEqual(state["campaign"]["wards"], {})
        self.assertNotIn("shugenja", state["campaign"]["players"]["first"]["cards"])
        public = game.view(state, "observer")
        self.assertEqual(public["activity"][-1]["removed"], {"by": "second", "unit": "Синоби", "power": 4})
        self.assertEqual(public["discard_piles"]["second"], [{"unit": "Синоби", "power": 4, "count": 1}])
        self.assertFalse(any(order["to"] == "11" and order["by"] == "second" for order in public["orders"]))

        with self.assertRaisesRegex(ValueError, "Выберите цель заново"):
            game.move(state, "first", {"step": step, "card": "scout", "card_order": 2})
        game.move(state, "first", {"step": step, "card": "scout", "card_order": 2, "orders_revision": 1})
        self.assertEqual(game.view(state, "first")["campaign"]["scouted"][0]["unit"], "Флот")

        game.resolve(state)
        self.assertEqual(state["board"]["11"]["owner"], "first")
        self.assertNotIn("orders_revision", state)
        revealed = game.view(state, "observer")["discard_piles"]["second"]
        self.assertIn({"unit": "Синоби", "power": 4, "count": 1}, revealed)

    def test_shugenja_releases_border_and_bluff_reappears_next_round(self):
        state = new_game()
        state.update(stage="orders", turn="first", first="first", remaining={"first": 1, "second": 1})
        state["inventories"]["second"]["hand"].clear()
        state["orders"] = [{"by": "second", "to": "10", "from": "sea", "unit": "Блеф", "power": 0}]
        self.assertNotIn("sea", game.placement_options(state, "first", "10"))
        game.move(state, "first", {"step": [1, "orders", 1], "card": "shugenja", "card_order": 0})
        self.assertIn("sea", game.placement_options(state, "first", "10"))
        self.assertEqual(game.view(state, "observer")["activity"][-1]["removed"]["unit"], "Блеф")
        self.assertEqual(game.view(state, "second")["hand"], [])
        self.assertEqual(game.view(state, "observer")["discard_piles"]["second"], [])
        state["remaining"] = {"first": 0, "second": 0}
        game.advance(state)
        self.assertEqual((state["round"], state["first"]), (2, "second"))
        self.assertIn("blank", [token["id"] for token in game.view(state, "second")["hand"]])

    def test_region_cards_with_matching_effects_keep_their_own_origins(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 5, "second": 5})
        for province in state["board"].values():
            if province["region"] in ("Краб", "Журавль"):
                province["owner"] = "first"
        variants.award_regions(state)
        cards = game.view(state, "first")["campaign"]["cards"]
        fortifications = {card["id"]:card["region"] for card in cards if card["effect"]=="fortify"}
        self.assertEqual(fortifications, {"region:Краб":"Краб", "region:Журавль":"Журавль"})
        target = next(key for key, province in state["board"].items() if province["owner"]=="first")
        game.move(state, "first", {"step":[1,"orders",5], "card":"region:Журавль", "card_target":target})
        cards = game.view(state, "first")["campaign"]["cards"]
        self.assertNotIn("region:Журавль", {card["id"] for card in cards})
        self.assertIn("region:Краб", {card["id"] for card in cards})
        self.assertEqual(state["activity"][-1]["region"], "Журавль")

    def test_first_player_card_is_private_and_single_use_per_round(self):
        state = new_game()
        state["players"]["third"] = {"clan": "Журавль", "active": True}
        game.begin(state, original_cards=False)
        state.update(stage="orders", turn="first", first="first",
                     remaining={"first": 5, "second": 5, "third": 5})
        for player, available in (("first", True), ("second", False), ("third", False)):
            cards = game.view(state, player)["campaign"]["cards"]
            self.assertEqual(any(card["id"] == "first_player" for card in cards), available)
        advance_hand = state["inventories"]["first"]
        token = advance_hand["bag"].pop()
        advance_hand["hand"].append(token)
        move = {"step": [1, "orders", 5], "card": "first_player", "token": token["id"]}
        game.move(state, "first", move)
        self.assertNotIn(token, advance_hand["hand"])
        self.assertIn(token, advance_hand["bag"])
        with self.assertRaises(ValueError):
            game.move(state, "first", move)

    def test_stored_map_updates_labels_and_can_award_mainland_card(self):
        state = new_game()
        for key in ("28", "29", "30"):
            state["board"][key].update(name="???", region="???", owner="first")
        self.assertTrue(game.refresh_map_labels(state))
        self.assertEqual(state["board"]["28"]["name"], "Запад нейтрального побережья")
        self.assertFalse(game.refresh_map_labels(state))
        variants.award_regions(state)
        self.assertEqual(state["campaign"]["claimed"], {"Нейтральное побережье": "first"})
        self.assertTrue(variants.goal_met("mainland", [
            province for province in state["board"].values() if province["owner"] == "first"
        ]))

    def test_blessing_affects_selected_order_without_revealing_strength(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 2, "second": 2})
        state["orders"] = [
            {"to": "11", "from": "", "by": "first", "unit": "Армия", "power": 2},
            {"to": "11", "from": "", "by": "first", "unit": "Флот", "power": 3},
            {"to": "11", "from": "10", "by": "second", "unit": "Армия", "power": 3},
        ]
        state["inventories"]["first"]["hand"].append({
            "id": "test", "unit": "Благословение", "power": 2,
        })
        move = {"step": [1, "orders", 2], "to": "11", "token": "test"}
        for bad in (2, -1, "0"):
            with self.assertRaises(ValueError):
                game.move(state, "first", dict(move, bless_order=bad))
        game.move(state, "first", dict(move, bless_order=0))
        self.assertEqual([order["power"] for order in state["orders"]], [4, 3, 3])
        opponent = game.view(state, "second")["orders"][0]
        self.assertNotIn("power", opponent)
        self.assertNotIn("unit", opponent)
        event = game.view(state, "second")["activity"][-1]
        self.assertEqual(event["order_index"], 0)
        self.assertEqual(event["origin"], state["orders"][0]["from"])
        self.assertNotIn("unit", event)
        self.assertNotIn("power", event)

    def test_fleet_in_province_center_bluffs_and_is_only_revealed_at_resolution(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 2, "second": 2})
        target = next(key for key, province in state["board"].items()
                      if province["owner"] == "second" and not province["coast"])
        hand = state["inventories"]["first"]["hand"]
        fleet = {"id": "test", "unit": "Флот", "power": 4}
        hand.append(fleet)
        move = {"step": [1, "orders", 2], "to": target, "placement": "center", "token": fleet["id"]}

        with self.assertRaisesRegex(ValueError, "Подтвердите размещение для блефа"):
            game.move(state, "first", move)
        self.assertEqual(state.get("activity", []), [])
        self.assertIn(fleet, hand)
        self.assertEqual(state["remaining"]["first"], 2)

        game.move(state, "first", dict(move, as_bluff=True))
        self.assertNotIn(fleet, hand)
        self.assertEqual(state["remaining"]["first"], 1)
        self.assertTrue(game.view(state, "first")["orders"][0]["feint"])
        self.assertEqual(game.view(state, "second")["orders"], [{"by": "first", "to": target, "from": ""}])
        self.assertEqual(game.view(state, "second")["activity"], [
            {"kind":"order", "round":1, "by":"first", "to":target, "order_index":0, "origin":""},
        ])
        game.resolve(state)
        self.assertEqual(state["board"][target]["owner"], "second")
        self.assertEqual(state["board"][target]["fort"], 0)
        self.assertEqual(state["history"][0]["results"], [])
        self.assertTrue(state["history"][0]["orders"][0]["feint"])
        self.assertEqual(state["activity"][-1], {"kind":"reveal", "round":1})

    def test_bluff_cannot_use_unavailable_slot_and_fleet_works_on_the_coast(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 2, "second": 2})
        target = next(key for key, province in state["board"].items()
                      if not province["owner"] and province["coast"])
        hand = state["inventories"]["first"]["hand"]
        hand.append({"id": "test", "unit": "Флот", "power": 4})
        move = {"step": [1, "orders", 2], "to": target, "placement": "sea", "token": "test"}

        with self.assertRaisesRegex(ValueError, "место недоступно"):
            game.move(state, "first", dict(move, placement="not-a-border", as_bluff=True))
        state["orders"].append({"by": "second", "unit": "Блеф", "from": "sea", "to": target, "power": 0})
        with self.assertRaisesRegex(ValueError, "место недоступно"):
            game.move(state, "first", dict(move, as_bluff=True))
        state["orders"].clear()
        game.move(state, "first", move)
        game.resolve(state)
        self.assertEqual(state["board"][target]["owner"], "first")

    def test_concession_winner_remains_after_leaving_finished_room(self):
        state = new_game()
        state.update(phase="finished", finish_reason="concession", concession_winners=["second"])
        state["players"]["first"]["active"] = False
        state["players"]["second"]["active"] = False
        self.assertEqual(game.view(state, "observer")["winners"], ["second"])

    def test_defense_grants_one_honor_and_one_defense_per_round(self):
        state = new_game()
        target = "14"
        defenders = [
            {"by": "second", "to": target, "from": "", "unit": unit, "power": 1}
            for unit in ("Армия", "Синоби")
        ]
        state["orders"] = defenders
        game.resolve(state)
        province = game.view(state, "first")["board"][target]
        self.assertEqual((province["fort"], province["honor"], province["defense"]), (1, 3, 3))

        state["round"] = 2
        state["orders"] = [{"by": "first", "to": target, "from": "", "unit": "Синоби", "power": 3}]
        game.resolve(state)
        result = state["history"][-1]["results"][0]
        self.assertTrue(result["fortified"])
        self.assertEqual(result["battle"]["defense"], 3)
        self.assertEqual(result["owner"], "second")
        state["phase"] = "finished"
        view = game.view(state, "first")
        self.assertEqual(view["board"][target]["honor"], 4)
        self.assertEqual(view["scores"]["second"], 4)

    def test_defense_in_desert_gives_no_honor_and_diplomacy_gives_no_defense(self):
        state = new_game()
        desert, capital = "25", "14"
        state["board"][desert]["owner"] = "second"
        state["orders"] = [
            {"by": "second", "to": desert, "from": "", "unit": "Армия", "power": 2},
            {"by": "second", "to": capital, "from": "", "unit": "Дипломатия", "power": 0},
            {"by": "first", "to": capital, "from": "", "unit": "Синоби", "power": 3},
        ]
        game.resolve(state)
        board = game.view(state, "first")["board"]
        self.assertEqual((board[desert]["honor"], board[desert]["defense"]), (0, 1))
        self.assertEqual((board[capital]["special"], board[capital]["fort"]), ("Мир", 0))

    def test_territory_card_bonuses_replace_each_other_and_survive_capture(self):
        state = new_game()
        state.update(stage="orders", turn="first", remaining={"first": 5, "second": 5})
        target = "28"
        province = state["board"][target]
        province.update(owner="first", fort=1)
        for region_province in state["board"].values():
            if region_province["region"] in ("Краб", "Феникс"):
                region_province["owner"] = "first"
        variants.award_regions(state)
        cards = game.view(state, "first")["campaign"]["cards"]
        self.assertIn("honor", {card["effect"] for card in cards})

        game.move(state, "first", {"step": [1, "orders", 5], "card": "region:Краб", "card_target": target})
        board = game.view(state, "second")["board"]
        self.assertEqual((board[target]["honor"], board[target]["defense"]), (5, 3))
        variants.reset_round(state["campaign"])
        state["round"] = 2
        game.move(state, "first", {"step": [2, "orders", 5], "card": "region:Феникс", "card_target": target})
        board = game.view(state, "second")["board"]
        self.assertEqual((board[target]["honor"], board[target]["defense"]), (6, 2))
        self.assertEqual(province["fort"], 1)

        state["orders"] = [{"by": "second", "to": target, "from": "", "unit": "Синоби", "power": 3}]
        game.resolve(state)
        captured = game.view(state, "second")["board"][target]
        self.assertEqual((captured["owner"], captured["fort"], captured["honor"], captured["defense"]),
                         ("second", 0, 5, 0))


if __name__ == "__main__":
    unittest.main()

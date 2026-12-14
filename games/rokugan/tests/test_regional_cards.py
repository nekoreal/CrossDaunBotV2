import unittest

import campaign_rules
import game
import regional_cards as cards
import variants


def table():
    state = {"phase": "playing", "players": {
        "a": {"name": "Акира", "clan": "Краб", "active": True},
        "b": {"name": "Юки", "clan": "Лев", "active": True},
        "c": {"name": "Рэн", "clan": "Скорпион", "active": True},
    }}
    game.begin(state)
    state.update(round=2, stage="upkeep", turn="a", first="a",
                 upkeep_passed=[], remaining={"a": 5, "b": 5, "c": 5})
    for inv in state["inventories"].values():
        inv["hand"].extend(inv["bag"][-5:])
        del inv["bag"][-5:]
    return state


def province(state, region, capital=False):
    return next(key for key,p in state["board"].items() if p["region"] == region and p["capital"] == capital)


def prepare_card(state, effect, uid="a"):
    region = next(region for region,pair in cards.REGION_DECKS.items() if effect in pair)
    state["campaign"]["region_cards"][region] = effect
    for p in state["board"].values():
        if p["region"] == region:
            p["owner"] = uid
    variants.award_regions(state)
    return "region:"+region


def action(state, reference=None, selected=None, **extra):
    return dict(card=reference, selections=selected or [],
                step=[state["round"], state["stage"], state["remaining"][state["turn"]]],
                orders_revision=state.get("orders_revision", 0), **extra)


class RegionalCards(unittest.TestCase):
    def test_new_campaign_runs_five_rounds_with_initiative_and_upkeep(self):
        state = table()
        game.begin(state)
        # Ensure a complete region exists when the first round resolves.
        state["campaign"]["region_cards"]["Краб"] = "harbor"
        for p in state["board"].values():
            if p["region"] == "Краб":
                p["owner"] = "a"
        for _ in range(150):
            if state["phase"] == "finished":
                break
            uid = state["turn"]
            if state["stage"] == "goals":
                goal = state["campaign"]["players"][uid]["options"][0]
                move = action(state, goal=goal)
            elif state["stage"] == "setup":
                target = next(key for key,p in state["board"].items() if not p["owner"] and not p["desert"])
                move = action(state, to=target)
            elif state["stage"] == "upkeep":
                move = action(state, upkeep_pass=True)
            else:
                token = next(t for t in state["inventories"][uid]["hand"] if t["id"] != "blank")
                move = action(state, token=token["id"], discard=True)
            game.move(state, uid, move)
        self.assertEqual(state["phase"], "finished")
        self.assertEqual(len(state["history"]), 5)
        self.assertEqual(sum(event["kind"] == "initiative" for event in state["activity"]), 4)
        self.assertEqual(sum(event["kind"] == "upkeep_pass" and event["by"] == "a"
                             for event in state["activity"]), 4)
        self.assertTrue(game.view(state, "a")["winners"])

    def test_new_table_draws_one_hidden_variant_in_each_region(self):
        state = table()
        deck = state["campaign"]["region_cards"]
        self.assertEqual(len(deck), 11)
        self.assertEqual(len({effect for pair in cards.REGION_DECKS.values() for effect in pair}), 22)
        self.assertEqual(set(deck), {p["region"] for p in state["board"].values()})
        self.assertTrue(all(effect in cards.REGION_DECKS[region] for region,effect in deck.items()))
        self.assertNotIn("region_cards", game.view(state, "b")["campaign"])
        self.assertEqual(len(state["campaign"]["initiative"]), 4)
        self.assertEqual(len(campaign_rules.GOALS), 12)

    def test_public_hands_show_card_counts_and_region_without_variant(self):
        state = table()
        reference = prepare_card(state, "honor_pair")
        for uid in ("b", "observer"):
            campaign = game.view(state, uid)["campaign"]
            self.assertEqual(campaign["public_hands"]["a"], {
                "scout": 2, "shugenja": 1, "regions": {"Журавль": 1},
            })
            self.assertNotIn("region_cards", campaign)
            self.assertFalse(any(card["id"] == reference for card in campaign.get("cards", [])))
        own = game.view(state, "a")["campaign"]
        card = next(card for card in own["cards"] if card["id"] == reference)
        self.assertEqual(card["effect"], "honor_pair")
        targets = [key for key,p in state["board"].items() if not p["desert"]][:2]
        game.move(state, "a", action(state, reference, targets))
        after = game.view(state, "b")["campaign"]["public_hands"]["a"]
        self.assertEqual(after["regions"], {})

    def test_award_at_resolution_and_transfer_then_consume(self):
        state = table()
        crab = [p for p in state["board"].values() if p["region"] == "Краб"]
        state["campaign"]["region_cards"]["Краб"] = "harbor"
        for p in crab[:-1]:
            p["owner"] = "a"
        crab[-1]["owner"] = "b"
        game.resolve(state)
        self.assertNotIn("Краб", state["campaign"]["claimed"])
        cards.replace_special(crab[-1], "Пепел")
        self.assertNotIn("Краб", state["campaign"]["claimed"])
        game.resolve(state)
        self.assertEqual(state["campaign"]["claimed"]["Краб"], "a")
        crab[0]["owner"] = None
        game.resolve(state)
        self.assertNotIn("region:Краб", state["campaign"]["players"]["a"]["cards"])
        for p in crab[:-1]:
            p["owner"] = "b"
        game.resolve(state)
        self.assertEqual(state["campaign"]["claimed"]["Краб"], "b")
        state["turn"] = "b"
        target = next(key for key,p in state["board"].items() if not p["coast"] and not p["special"])
        game.move(state, "b", action(state, "region:Краб", [target]))
        for p in crab[:-1]:
            p["owner"] = "a"
        game.resolve(state)
        self.assertNotIn("Краб", state["campaign"]["claimed"])
        self.assertIn("Краб", state["campaign"]["spent_regions"])
        self.assertEqual(state["board"][target]["special"], "Гавань")

    def test_upkeep_turn_order_pass_resets_and_excludes_shadow_cards(self):
        state = table()
        card_a = prepare_card(state, "trade", "a")
        card_b = prepare_card(state, "harvest", "b")
        prepare_card(state, "purge", "c")
        game.move(state, "a", action(state, upkeep_pass=True))
        self.assertEqual(state["turn"], "b")
        target = province(state, "Нейтральное побережье")
        game.move(state, "b", action(state, card_b, [target]))
        self.assertEqual(state["turn"], "a")
        self.assertEqual(state["board"][target]["fort"], 2)
        game.move(state, "a", action(state, card_a, [target]))
        self.assertEqual((state["stage"], state["turn"]), ("orders", "a"))
        self.assertEqual(game.province_honor(state["board"][target]), state["board"][target]["value"] + 4)

    def test_multi_target_cards_validate_distinct_provinces_before_commit(self):
        for effect, count, bonus in (("levies", 3, {"honor":1,"defense":1}),
                                      ("honor_pair", 2, {"honor":1})):
            with self.subTest(effect=effect):
                state = table()
                reference = prepare_card(state, effect)
                step = game.card_options(state, "a", action(state, reference))[1]
                targets = [key for key, label in step["options"][:count]]
                self.assertTrue(all(not state["board"][key]["desert"] for key in targets))
                with self.assertRaises(ValueError):
                    game.move(state, "a", action(state, reference, [targets[0]]*count))
                self.assertTrue(all("card_bonus" not in state["board"][key] for key in targets))
                game.move(state, "a", action(state, reference, targets))
                self.assertTrue(all(state["board"][key]["card_bonus"] == bonus for key in targets))

    def test_marker_cards_change_rules_and_replace_previous_bonuses(self):
        for effect, expected, bonus in (("harbor", "Гавань", None), ("battlefield", "Поле битвы", None),
                                        ("shrine", "Святилище", None), ("kami", "", {"honor":1,"defense":2}),
                                        ("honor_four", "", {"base_honor":4})):
            with self.subTest(effect=effect):
                state = table()
                reference = prepare_card(state, effect)
                target = next(key for key,p in state["board"].items() if not p["coast"] and not p["desert"])
                state["board"][target].update(owner="a", card_bonus={"honor":1})
                game.move(state, "a", action(state, reference, [target]))
                self.assertEqual(state["board"][target]["special"], expected)
                self.assertEqual(state["board"][target].get("card_bonus"), bonus)
                if effect == "harbor":
                    self.assertIn("Флот", game.placement_options(state, "a", target)["center"])
                    self.assertTrue(any("Флот" in units for units in game.placement_options(state, "b", target).values()))
                if effect == "battlefield":
                    self.assertNotIn("Дипломатия", game.placement_options(state, "a", target)["center"])
                    self.assertNotIn("Погром", game.placement_options(state, "b", target)["center"])
                if effect == "shrine":
                    self.assertEqual(game.placement_options(state, "b", target), {})

    def test_control_effects_preserve_special_tokens_where_appropriate(self):
        for effect in ("pirates", "envoy", "uprising", "restore_land", "unity", "exchange"):
            with self.subTest(effect=effect):
                state = table()
                reference = prepare_card(state, effect)
                home = province(state, "Краб", capital=True)
                away = province(state, "Скорпион", capital=True)
                extra = province(state, "Краб")
                state["board"][extra]["owner"] = "a"
                if effect == "pirates":
                    game.move(state, "a", action(state, reference, [home, extra]))
                    self.assertEqual(state["board"][home]["special"], "Пепел")
                    self.assertEqual(state["board"][extra]["fort"], 3)
                elif effect == "envoy":
                    game.move(state, "a", action(state, reference, [away, home]))
                    self.assertEqual(state["board"][away]["special"], "Мир")
                    self.assertEqual(state["board"][home]["fort"], 2)
                elif effect == "uprising":
                    cards.replace_special(state["board"][home], "Мир")
                    game.move(state, "a", action(state, reference, [home]))
                    self.assertEqual((state["board"][home]["special"], state["board"][home]["fort"]), ("", 2))
                elif effect == "restore_land":
                    cards.replace_special(state["board"][away], "Пепел")
                    game.move(state, "a", action(state, reference, [away]))
                    self.assertEqual((state["board"][away]["owner"], state["board"][away]["fort"]), ("a", 1))
                elif effect == "unity":
                    game.move(state, "a", action(state, reference, [home, extra]))
                    self.assertEqual([state["board"][key]["fort"] for key in (home,extra)], [1,1])
                else:
                    state["board"][home].update(fort=3, special="Мир")
                    game.move(state, "a", action(state, reference, [home, away]))
                    self.assertEqual((state["board"][home]["owner"], state["board"][home]["special"]), ("c", "Мир"))
                    self.assertEqual((state["board"][away]["owner"], state["board"][away]["fort"]), ("a", 3))

    def test_veteran_and_recruits_do_not_duplicate_discarded_tokens(self):
        for effect, count in (("veteran", 1), ("recruits", 2)):
            with self.subTest(effect=effect):
                state = table()
                reference = prepare_card(state, effect)
                state["manual_discards"] = [dict(by="a",unit="Армия",power=1)]*count
                inv = state["inventories"]["a"]
                outgoing = inv["hand"][1:count+1]
                selections = ["Армия:1"]*count + [value for t in outgoing for value in (t["id"], "bag")]
                previous = len(inv["hand"])
                game.move(state, "a", action(state, reference, selections))
                self.assertEqual(len(inv["hand"]), previous)
                self.assertTrue(all(t in inv["bag"] for t in outgoing))
                self.assertFalse(game.discard_piles(state, "a")["a"])

    def test_spies_result_is_private_and_bluff_is_blocked_for_one_round(self):
        state = table()
        reference = prepare_card(state, "spies")
        game.move(state, "a", action(state, reference, ["b"]))
        self.assertEqual(game.view(state, "a")["campaign"]["spy"]["by"], "b")
        self.assertIsNone(game.view(state, "c")["campaign"]["spy"])
        state["turn"] = "b"
        with self.assertRaisesRegex(ValueError, "запрещает"):
            game.move(state, "b", action(state, to=province(state, "Лев", True), token="blank", placement="center"))
        variants.reset_round(state["campaign"])
        self.assertFalse(game.view(state, "b")["campaign"]["bluff_blocked"])

    def test_first_player_removes_one_order_without_disclosing_it(self):
        state = table()
        state["stage"] = "orders"
        target = province(state, "Лев", capital=True)
        state["orders"] = [dict(by="b",unit="Синоби",power=3,to=target,token_id="known",**{"from":""})]
        game.move(state, "a", action(state, "first_player", ["0"]))
        self.assertEqual(state["orders"], [])
        self.assertEqual(game.view(state, "a")["campaign"]["scouted"][0]["unit"], "Синоби")
        self.assertFalse(game.view(state, "b")["campaign"]["scouted"])
        self.assertIn(dict(id="known",unit="Синоби",power=3), state["inventories"]["b"]["bag"])
        self.assertNotIn("removed", state["activity"][-1])
        with self.assertRaises(ValueError):
            game.move(state, "a", action(state, "first_player", ["0"]))

    def test_shadow_inspection_requires_public_discard_and_blocks_other_actions(self):
        state = table()
        reference = prepare_card(state, "dark_favors")
        state["stage"] = "orders"
        home, opposing = province(state, "Краб", True), province(state, "Лев", True)
        state["orders"] = [dict(by="b",unit="Синоби",power=3,to=opposing,**{"from":""})]
        game.move(state, "a", action(state, reference, [home, "0", "-"]))
        self.assertIsNone(state["board"][home]["owner"])
        self.assertEqual(len(state["orders"]), 1)
        self.assertFalse(game.view(state, "b")["campaign"]["scouted"])
        self.assertIn("Синоби", game.card_options(state, "a", action(state, "dark_finish"))[1]["options"][0][1])
        with self.assertRaises(ValueError):
            game.move(state, "a", action(state, "scout", card_order=0))
        game.move(state, "a", action(state, "dark_finish", ["0"]))
        self.assertEqual(game.view(state, "b")["discard_piles"]["b"][0]["unit"], "Синоби")

    def test_shadow_purge_discards_two_and_uses_turn(self):
        state = table()
        reference = prepare_card(state, "purge")
        state["stage"] = "orders"
        target = province(state, "Лев", True)
        state["orders"] = [
            dict(by="b",unit="Синоби",power=3,to=target,**{"from":""}),
            dict(by="c",unit="Синоби",power=4,to=target,bonus=2,**{"from":""}),
            dict(by="b",unit="Армия",power=2,to=target,**{"from":""}),
        ]
        with self.assertRaises(ValueError):
            game.move(state, "a", action(state, reference, ["blank", "0", "1"]))
        game.move(state, "a", action(state, reference, ["blank", "0", "2"]))
        self.assertEqual((state["turn"], state["remaining"]["a"]), ("b", 4))
        self.assertEqual([o["by"] for o in state["orders"]], ["c"])
        self.assertEqual(len(game.view(state, "b")["discard_piles"]["b"]), 2)

    def test_shadow_removes_special_markers_or_revives_an_open_order(self):
        for effect in ("inspire_fear", "revive"):
            with self.subTest(effect=effect):
                state = table()
                reference = prepare_card(state, effect)
                state["stage"] = "orders"
                home = province(state, "Краб", True)
                opposing = province(state, "Лев", True)
                state["board"][home]["fort"] = 1
                if effect == "inspire_fear":
                    cards.replace_special(state["board"][opposing], "Мир")
                    game.move(state, "a", action(state, reference, [home, opposing, "-"]))
                    self.assertEqual(state["board"][opposing]["special"], "")
                else:
                    state["manual_discards"] = [dict(by="a",unit="Армия",power=2)]
                    game.move(state, "a", action(state, reference, [home, "Армия:2", home+"|center"]))
                    self.assertTrue(game.view(state, "b")["orders"][0]["faceup"])
                    self.assertEqual(game.view(state, "b")["orders"][0]["unit"], "Армия")
                    self.assertFalse(game.discard_piles(state, "a")["a"])
                self.assertEqual((state["turn"], state["remaining"]["a"]), ("a", 5))
                self.assertEqual((state["board"][home]["owner"], state["board"][home]["fort"]), ("a", 0))

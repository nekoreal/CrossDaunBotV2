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
    game.begin(state)
    return state


class GameRegressions(unittest.TestCase):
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

    def test_concession_winner_remains_after_leaving_finished_room(self):
        state = new_game()
        state.update(phase="finished", finish_reason="concession", concession_winners=["second"])
        state["players"]["first"]["active"] = False
        state["players"]["second"]["active"] = False
        self.assertEqual(game.view(state, "observer")["winners"], ["second"])


if __name__ == "__main__":
    unittest.main()

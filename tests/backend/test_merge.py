"""Check the one merge: its rules one by one, then on random histories of a contract and a home."""

import copy
import importlib.util
from pathlib import Path
import random
import unittest

SPEC = importlib.util.spec_from_file_location("ha_panel_merge_test", Path(__file__).resolve().parents[2] / "integration/ha_panel/merge.py")
MERGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MERGE)

HISTORIES, STEPS = 4000, 25
NAMES, FIELDS, VALUES, LABELS = "abc", ("name", "area", "labels"), "123", "xyz"


def merge(base, new, onto, new_wins):
    return MERGE.merge(base, new, onto, new_wins, lambda _name: ("labels",))


def edited(r, document):
    """The document after one edit: an item or a field added, changed or removed."""
    document = copy.deepcopy(document)
    name = r.choice(NAMES)
    if name not in document:
        return document | {name: {"name": r.choice(VALUES)}}
    if r.random() < 0.15:
        del document[name]
        return document
    field = r.choice(FIELDS)
    if field == "labels":
        labels = sorted({*document[name].pop(field, ())} ^ {r.choice(LABELS)})
        document[name] |= {field: labels} if labels else {}
    elif field == "area" and r.random() < 0.3:
        document[name].pop(field, None)
    else:
        document[name][field] = r.choice(VALUES)
    return document


class History:
    """A contract and a home that change in any order, deployed, exported and imported in between."""

    def __init__(self, seed):
        self.r = random.Random(seed)
        self.contract = {}
        for _ in range(3):
            self.contract = edited(self.r, self.contract)
        self.base, self.home, self.exports, self.imported = self.contract, self.contract, [], -1

    def run(self, check_import):
        for time in range(STEPS):
            action = self.r.random()
            if action < 0.3:
                self.contract = edited(self.r, self.contract)
            elif action < 0.6:
                self.home = edited(self.r, self.home)
            elif action < 0.7:
                self.home, _ = merge(self.base, self.contract, self.home, True)
                self.base = self.contract
            elif action < 0.85:
                self.exports.append((time, self.base, self.home))
            elif self.exports:
                made, base, home = self.r.choice(self.exports)
                # An importer refuses one that is older than the last it took.
                if made >= self.imported:
                    before, self.imported = self.contract, made
                    self.contract, _ = merge(base, home, before, False)
                    check_import(base, home, before, self.contract)


class MergeTest(unittest.TestCase):
    def test_what_one_side_changed_counts_and_the_same_change_is_none(self):
        base = {"one": {"name": "A", "icon": "x"}, "two": {"name": "B"}}
        new = {"one": {"name": "C", "icon": "x"}, "two": {"name": "D"}, "three": {"name": "E"}}
        onto = {"one": {"name": "A", "icon": "y"}, "two": {"name": "D"}}
        for new_wins in (True, False):
            self.assertEqual(merge(base, new, onto, new_wins), ({"one": {"name": "C", "icon": "y"}, "two": {"name": "D"}, "three": {"name": "E"}}, []))
        self.assertEqual(onto, {"one": {"name": "A", "icon": "y"}, "two": {"name": "D"}})

    def test_a_field_changed_on_both_sides_is_a_clash(self):
        documents = {"one": {"name": "A"}}, {"one": {"name": "B"}}, {"one": {"name": "C"}}
        clashes = [("one", "name", "B", "C")]
        self.assertEqual(merge(*documents, True), ({"one": {"name": "B"}}, clashes))
        self.assertEqual(merge(*documents, False), ({"one": {"name": "C"}}, clashes))

    def test_a_deletion_against_any_change_is_a_clash(self):
        base, changed = {"one": {"name": "A", "labels": ["x"]}}, {"one": {"name": "A"}}
        self.assertEqual(merge(base, {}, base, False), ({}, []))
        self.assertEqual(merge(base, {}, changed, False), (changed, [("one", None, None, {"name": "A"})]))
        self.assertEqual(merge(base, {}, changed, True)[0], {})
        self.assertEqual(merge(base, changed, {}, False), ({}, [("one", None, {"name": "A"}, None)]))
        self.assertEqual(merge(base, changed, {}, True)[0], changed)

    def test_sets_merge_by_element_and_never_clash(self):
        item = lambda *labels: {"one": {"labels": list(labels)}}
        self.assertEqual(merge(item("a", "b"), item("b", "c"), item("a", "b", "x"), False), (item("b", "c", "x"), []))
        self.assertEqual(merge(item("a"), {"one": {}}, item("a", "x"), True), (item("x"), []))
        self.assertEqual(merge(item("a"), {"one": {}}, item("a"), True), ({"one": {}}, []))
        self.assertEqual(merge(item("a", "b"), item("a"), item(), True), (item(), []))

    def test_a_field_declared_without_a_value_is_written_and_a_missing_one_is_removed(self):
        self.assertEqual(merge({"one": {}}, {"one": {"area": None}}, {"one": {}}, True), ({"one": {"area": None}}, []))
        self.assertEqual(merge({"one": {"area": "a"}}, {"one": {}}, {"one": {"area": "a"}}, True), ({"one": {}}, []))
        self.assertEqual(merge({"one": {"area": None}}, {}, {"one": {}}, False), ({}, []))

    def test_an_import_changes_only_what_the_home_changed_and_only_once(self):
        def check(base, home, before, after):
            for name in before.keys() | after.keys():
                if base.get(name) == home.get(name):
                    self.assertEqual(before.get(name), after.get(name))
            self.assertEqual(merge(base, home, after, False)[0], after)

        for seed in range(HISTORIES):
            with self.subTest(seed=seed):
                History(seed).run(check)

    def test_after_an_import_and_a_deployment_both_agree_and_nothing_was_lost_unasked(self):
        clashing = 0
        for seed in range(HISTORIES):
            history = History(seed)
            history.run(lambda *_: None)
            contract, asked = merge(history.base, history.home, history.contract, False)
            home, displaced = merge(history.base, contract, history.home, True)
            with self.subTest(seed=seed):
                self.assertEqual(home, contract)
                self.assertLessEqual({name for name, *_ in displaced}, {name for name, *_ in asked})
            clashing += bool(asked)
        self.assertGreater(clashing, HISTORIES / 10)


if __name__ == "__main__":
    unittest.main()

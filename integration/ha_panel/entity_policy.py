"""Apply administrator-authored entity settings."""

import asyncio

from .store import InvalidData, POLICY_FILE, POLICY_SECTION, decode_policy
from .wanted import FAILED, WAITING, Area, EntitySetting, Label


class EntityPolicy:
    def __init__(self, home, store):
        self.home = home
        self.store = store
        self.lock = asyncio.Lock()
        self.status = {"failures": [], "missing": []}
        self.listeners = set()

    def register(self):
        self.home.watch((EntitySetting, Area, Label), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            content, _, _ = await asyncio.to_thread(self.store.read, POLICY_SECTION, POLICY_FILE)
            try:
                rules = decode_policy(content)
            except InvalidData as error:
                self.publish({"failures": [], "missing": [], "error": str(error)})
                return
            failures, missing = [], []
            for rule in rules:
                ref = rule["ref"]
                outcomes = {field: await self.home.ensure(EntitySetting(ref, field, value)) for field, value in rule.get("settings", {}).items()}
                if any(outcome.state == WAITING for outcome in outcomes.values()):
                    missing.append(ref)
                errors = {field: outcome.reason for field, outcome in outcomes.items() if outcome.state == FAILED}
                if errors:
                    failures.append({"ref": ref, "errors": errors})
            self.publish({"failures": failures, "missing": missing})

    def publish(self, status):
        # Every run reports: an issue stored by an earlier HA run clears on the first clean run.
        self.home.report(POLICY_SECTION, status["failures"])
        if status == self.status:
            return
        self.status = status
        for listener in tuple(self.listeners):
            listener(status)

    def subscribe(self, listener):
        self.listeners.add(listener)
        listener(self.status)
        return lambda: self.listeners.discard(listener)

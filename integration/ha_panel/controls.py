"""What a user operates from the panel. Home Assistant decides who may; hiding a control protects nothing."""

from .serving import Message, Refused
from .wanted import APPLIED, Switched


class Controls:
    def __init__(self, home):
        self.home = home

    async def switchable(self, caller, entity_ids):
        return await self.home.switchable(caller.user_id, entity_ids)

    async def switch(self, caller, entity_id, on):
        outcome = await self.home.ensure(Switched(entity_id, on, caller.user_id))
        if outcome.state != APPLIED:
            raise Refused("not_switched", outcome.reason)

    def offers(self):
        return (
            Message("ha_panel/switchable", self.switchable, {"entity_ids": [str]}, admin=False),
            Message("ha_panel/switch", self.switch, {"entity_id": str, "on": bool}, admin=False),
        )

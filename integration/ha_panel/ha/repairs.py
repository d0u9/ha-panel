"""The issues an administrator resolves in Repairs."""

from homeassistant.components.repairs import ConfirmRepairFlow

from .issues import DELETE_COPIES
from .release import ACCEPT


class AcceptRelease(ConfirmRepairFlow):
    """Accept a release the panel was not tested on."""

    async def async_step_confirm(self, user_input=None):
        if user_input is not None and not await self.hass.data[ACCEPT]():
            return self.async_abort(reason="not_saved")
        return await super().async_step_confirm(user_input)


class DeleteCopies(ConfirmRepairFlow):
    """Show what was replaced, then ask once more before the copies the issue names are deleted."""

    def __init__(self, copies):
        self.copies = copies

    async def async_step_confirm(self, user_input=None):
        return await super().async_step_confirm() if user_input is None else await self.async_step_delete()

    async def async_step_delete(self, user_input=None):
        if user_input is None:
            return self.async_show_form(step_id="delete")
        if not await self.hass.data[DELETE_COPIES](self.copies["section"], self.copies["versions"].split(",")):
            return self.async_abort(reason="not_deleted")
        return self.async_create_entry(data={})


async def async_create_fix_flow(_hass, _issue_id, data):
    return DeleteCopies(data) if data and "versions" in data else AcceptRelease()

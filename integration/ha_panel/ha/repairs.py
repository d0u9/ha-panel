"""The issues an administrator resolves in Repairs."""

from homeassistant.components.repairs import ConfirmRepairFlow

from .issues import KEPT_COPIES, as_list
from .release import ACCEPT


class AcceptRelease(ConfirmRepairFlow):
    """Accept a release the panel was not tested on."""

    async def async_step_confirm(self, user_input=None):
        if user_input is not None and not await self.hass.data[ACCEPT]():
            return self.async_abort(reason="not_saved")
        return await super().async_step_confirm(user_input)


class DeleteCopies(ConfirmRepairFlow):
    """Show what was replaced, then ask once more before the copies that were shown are deleted."""

    def __init__(self, section):
        self.section = section
        self.versions = []

    async def async_step_confirm(self, user_input=None):
        if user_input is not None:
            return await self.async_step_delete()
        self.versions, found = await self.hass.data[KEPT_COPIES].read(self.section)
        return self.async_show_form(step_id="confirm", description_placeholders={"section": self.section, "details": as_list(found)})

    async def async_step_delete(self, user_input=None):
        if user_input is None:
            return self.async_show_form(step_id="delete")
        if error := await self.hass.data[KEPT_COPIES].delete(self.section, self.versions):
            return self.async_abort(reason="not_deleted", description_placeholders={"error": error})
        if (await self.hass.data[KEPT_COPIES].read(self.section))[0]:
            # Another copy was kept meanwhile; to finish would delete the issue that has it.
            return await self.async_step_confirm()
        return self.async_create_entry(data={})


async def async_create_fix_flow(_hass, _issue_id, data):
    return DeleteCopies(data["section"]) if data else AcceptRelease()

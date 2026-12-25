"""The one issue an administrator resolves in Repairs: accepting a release the panel was not tested on."""

from homeassistant.components.repairs import ConfirmRepairFlow

from .release import ACCEPT


class AcceptRelease(ConfirmRepairFlow):
    async def async_step_confirm(self, user_input=None):
        if user_input is not None and not await self.hass.data[ACCEPT]():
            return self.async_abort(reason="not_saved")
        return await super().async_step_confirm(user_input)


async def async_create_fix_flow(_hass, _issue_id, _data):
    return AcceptRelease()

"""Create the Dev-only fixture registration."""

from homeassistant.config_entries import ConfigFlow


class DemoConfigFlow(ConfigFlow, domain="ha_panel_demo"):
    VERSION = 1

    async def async_step_import(self, _data):
        await self.async_set_unique_id("ha-panel-demo")
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title="HA Panel simulated devices", data={})

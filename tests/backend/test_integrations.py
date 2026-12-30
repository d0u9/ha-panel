"""Exercise the integrations section, from the contract to an invented Home Assistant MQTT entry."""

import json
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from support import ContractCase, load_panel
from test_devices import InvalidData, stubs


def schema(fields):
    return SimpleNamespace(schema=fields)


# Like HA's MQTT broker form: TLS and client settings sit in a required section, with two required choices.
OTHER = schema(dict.fromkeys(("client_id", "keepalive", "set_client_cert", "client_cert", "client_cert_file", "client_key", "client_key_file", "set_ca_cert",
                              "certificate", "certificate_file", "tls_insecure", "transport", "ws_path", "ws_headers")))
BROKER_FORM = schema({"broker": None, "port": None, "protocol": None, "username": None, "password": None,
                      "other_settings": SimpleNamespace(schema=OTHER)})
FILES = {"certificate": "certificate_file", "client_cert": "client_cert_file", "client_key": "client_key_file"}


class BrokerFlow:
    """Like HA: the form replaces everything but a password it is not given, and keeps an uploaded certificate when told to."""

    def __init__(self, entries):
        self.entries = entries
        self.context = None
        self.answers = []
        self.state = "loaded"

    async def async_init(self, domain, context):
        self.context = context
        return {"type": "form", "flow_id": "example", "step_id": "broker", "data_schema": BROKER_FORM}

    async def async_configure(self, flow_id, answer):
        self.answers.append(answer)
        other = answer.get("other_settings")
        if "broker" not in answer or other is None or not {"set_client_cert", "set_ca_cert"} <= other.keys() or FILES.keys() & other.keys():
            raise InvalidData("Schema validation failed")
        old = self.entries[0].data if self.entries else {}
        chosen = {"certificate": other["set_ca_cert"] == "custom", "client_cert": other["set_client_cert"], "client_key": other["set_client_cert"]}
        data = {key: value for key, value in (answer | other).items() if key != "other_settings" and not key.startswith("set_") and key not in FILES.values()}
        for name, custom in chosen.items():
            if custom and FILES[name] in other:
                data[FILES[name]] = other[FILES[name]]
            elif custom:
                data[name] = old[name]
        if other["set_ca_cert"] == "auto":
            data["certificate"] = "auto"
        if "ws_headers" in data:
            data["ws_headers"] = json.loads(data["ws_headers"])
        if "password" not in data and "password" in old:
            data["password"] = old["password"]
        options = self.entries[0].options if self.entries else {}
        self.entries[:] = [SimpleNamespace(domain="mqtt", entry_id="example", data=data, options=options, state=self.state)]
        if self.context["source"] == "reconfigure":
            return {"type": "abort", "reason": "reconfigure_successful"}
        return {"type": "create_entry"}


class OptionsFlow:
    """Like HA: a field that is not given keeps the option in use; a message has a field for each of its parts."""

    PARTS = {"topic": "", "payload": "", "qos": 0, "retain": False}

    def __init__(self, entries):
        self.entries, self.answers = entries, []

    async def async_init(self, _entry_id):
        fields = ["discovery", "discovery_prefix", *(f"{name}_{part}" for name in ("birth", "will") for part in ("enable", *self.PARTS))]
        return {"type": "form", "flow_id": "options", "step_id": "options", "data_schema": schema(dict.fromkeys(fields))}

    async def async_configure(self, _flow_id, answer):
        self.answers.append(answer)
        options = {"discovery": True, "discovery_prefix": "homeassistant"} | self.entries[0].options
        options |= {key: value for key, value in answer.items() if key in options}
        for name in ("birth", "will"):
            if f"{name}_topic" in answer:
                options[f"{name}_message"] = {part: answer.get(f"{name}_{part}", default) for part, default in self.PARTS.items()}
            if not answer.get(f"{name}_enable", options.get(f"{name}_message") != {}):
                options[f"{name}_message"] = {}
        self.entries[0].options = options
        return {"type": "create_entry"}


def mqtt(broker=None, options=None, secrets=("password",)):
    settings = {"broker": "example.invalid", "port": 1883} | (broker or {})
    return {"mqtt": {f"broker/{name}": value for name, value in settings.items()} | {f"options/{name}": value for name, value in (options or {}).items()} | {"secrets": list(secrets)}}


class MqttTest(ContractCase):
    section, document = "integrations", "integrations.json"

    def test_a_setting_belongs_to_a_step_that_is_known(self):
        self.panel.section.validate(json.dumps(mqtt()).encode())
        for field in ("broker", "broker/", "other/port", "steps"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.panel.section.validate(json.dumps({"mqtt": mqtt()["mqtt"] | {field: 1}}).encode())

    def setUp(self):
        super().setUp()
        self.issues, self.entries, self.removed = Mock(), [], []
        self.flow, self.options = BrokerFlow(self.entries), OptionsFlow(self.entries)

        async def remove(entry_id):
            self.removed.append(entry_id)
            self.entries.clear()

        self.hass = SimpleNamespace(is_stopping=False, state="running", bus=SimpleNamespace(async_listen=Mock()), config_entries=SimpleNamespace(
            flow=self.flow, options=self.options, async_entries=lambda _domain: self.entries, async_remove=remove))
        self.panel = load_panel("integrations", stubs(self.issues))

    def declare(self, document, password="invented-secret", **others):
        super().declare(document)
        (self.contract / "credentials.json").write_text(json.dumps({"mqtt": {"password": password} | others}))

    async def start(self, **options):
        self.flow.answers.clear()
        self.options.answers.clear()
        await super().start(**options)

    @property
    def data(self):
        return self.entries[0].data

    async def test_the_broker_is_added_once_and_edits_survive(self):
        self.declare(mqtt())
        await self.start()
        self.assertEqual((self.flow.context, self.data), ({"source": "user"}, {"broker": "example.invalid", "port": 1883, "password": "invented-secret"}))
        self.assertEqual(self.flow.answers[0]["other_settings"], {"set_client_cert": False, "set_ca_cert": "off"})
        self.data["port"] = 1999
        await self.start()
        self.assertEqual((self.flow.answers, self.runner.pending), ([], []))

    async def test_only_what_changed_is_set_and_the_rest_stays(self):
        self.declare(mqtt({"username": "alice"}))
        await self.start()
        self.data.update(keepalive=30, username="edited", certificate="-----CA-----", client_cert="cert", client_key="key", ws_headers={"a": "b"})
        self.declare(mqtt({"username": "alice", "port": 1884}))
        await self.start()
        self.assertEqual(self.flow.context, {"source": "reconfigure", "entry_id": "example"})
        self.assertEqual(self.data, {"broker": "example.invalid", "port": 1884, "username": "edited", "password": "invented-secret", "keepalive": 30,
                                     "certificate": "-----CA-----", "client_cert": "cert", "client_key": "key", "ws_headers": {"a": "b"}})
        self.assertEqual(self.preserved(), [])

    async def test_a_conflict_is_preserved_without_a_secret(self):
        self.declare(mqtt())
        await self.start()
        self.data["port"] = 1999
        self.declare(mqtt({"port": 1884}))
        await self.start()
        document, = self.preserved()
        self.assertEqual((self.data["port"], json.loads(document)), (1884, mqtt({"port": 1999})))

    async def test_a_changed_password_is_set_and_what_is_no_longer_declared_is_cleared(self):
        self.declare(mqtt({"username": "alice"}))
        await self.start()
        self.declare(mqtt({"username": "alice"}), password="new-secret")
        await self.start()
        self.assertEqual((self.data["password"], self.runner.pending), ("new-secret", []))
        self.declare(mqtt(secrets=()))
        await self.start()
        # Home Assistant's form keeps a password it is not given, so it gets an empty one.
        self.assertEqual((self.data, self.runner.pending), ({"broker": "example.invalid", "port": 1883, "password": ""}, []))

    async def test_certificate_files_stay_and_one_way_to_give_a_certificate_replaces_the_other(self):
        files = {"certificate_file": "/example/ca.pem", "client_cert_file": "/example/cert.pem", "client_key_file": "/example/key.pem"}
        self.declare(mqtt())
        await self.start()
        self.data.update(files)
        self.declare(mqtt({"port": 1884}))
        await self.start()
        self.assertEqual(self.data | files, self.data)
        self.declare(mqtt({"port": 1884, "certificate": "auto"}))
        await self.start()
        self.assertEqual((self.data["certificate"], "certificate_file" in self.data, self.data["client_key_file"]), ("auto", False, "/example/key.pem"))
        self.declare(mqtt({"port": 1884, "certificate_file": "/example/other.pem"}))
        await self.start()
        self.assertEqual(("certificate" in self.data, self.data["certificate_file"], self.runner.pending), (False, "/example/other.pem", []))
        # Also when the other one was chosen in the home.
        del self.data["certificate_file"]
        self.data["certificate"] = "auto"
        self.declare(mqtt({"port": 1884, "certificate_file": "/example/third.pem"}))
        await self.start()
        self.assertEqual(("certificate" in self.data, self.data.get("certificate_file"), self.runner.pending), (False, "/example/third.pem", []))

    async def test_a_certificate_can_become_a_secret_only_with_the_text_the_home_has(self):
        self.declare(mqtt({"certificate": "auto"}))
        await self.start()
        self.data["certificate"] = "-----CA-----"
        self.flow.answers.clear()
        self.declare(mqtt(secrets=("certificate", "password")), certificate="-----OTHER-----")
        await self.start()
        self.assertEqual((self.flow.answers, self.data["certificate"]), ([], "-----CA-----"))
        self.assertEqual([problem["error"] for problem in self.problems()], ["Home Assistant takes a certificate only by upload or as a file."])
        self.declare(mqtt(secrets=("certificate", "password")), certificate="-----CA-----")
        await self.start()
        self.assertEqual(self.runner.pending, [])

    async def test_a_change_adds_a_broker_deleted_in_the_home_completely(self):
        self.declare(mqtt())
        await self.start()
        self.entries.clear()
        await self.start()
        self.assertEqual(self.entries, [])
        self.declare(mqtt({"port": 1884}))
        await self.start()
        self.assertEqual((self.data, self.runner.pending), ({"broker": "example.invalid", "port": 1884, "password": "invented-secret"}, []))

    async def test_websocket_headers_are_a_secret_given_as_json(self):
        self.declare(mqtt({"transport": "websockets"}, secrets=("password", "ws_headers")), ws_headers='{"X-Example": "1"}')
        await self.start()
        self.assertEqual((self.data["ws_headers"], self.problems()), ({"X-Example": "1"}, []))
        for broken in ('["invented"]', '{"X-Example": 1}', "invented"):
            self.declare(mqtt({"transport": "websockets"}, secrets=("password", "ws_headers")), ws_headers=broken)
            await self.start()
            self.assertEqual((self.data["ws_headers"], [problem["error"] for problem in self.problems()]),
                             ({"X-Example": "1"}, ["The secret ws_headers is not a JSON object of texts."]))

    async def test_options_change_alone(self):
        self.declare(mqtt(options={"discovery": True}))
        await self.start()
        self.entries[0].options = {"discovery": True, "discovery_prefix": "edited"}
        self.declare(mqtt(options={"discovery": False}))
        await self.start()
        self.assertEqual((self.flow.answers, self.entries[0].options), ([], {"discovery": False, "discovery_prefix": "edited"}))

    async def test_messages_are_set_part_by_part_and_others_stay(self):
        self.declare(mqtt(options={"birth_message": {"topic": "example/status", "payload": "on"}}))
        await self.start()
        self.assertEqual(self.entries[0].options["birth_message"], {"topic": "example/status", "payload": "on", "qos": 0, "retain": False})
        self.assertEqual((self.runner.pending, "will_message" in self.entries[0].options), ([], False))
        self.declare(mqtt(options={"birth_message": {}, "discovery": False}))
        await self.start()
        self.assertEqual((self.entries[0].options["birth_message"], self.runner.pending), ({}, []))
        self.declare(mqtt(options={"birth_message": {}, "discovery": True}))
        await self.start()
        self.assertEqual(self.entries[0].options["birth_message"], {})

    async def test_a_missing_password_is_refused(self):
        self.declare(mqtt(), password="")
        await self.start()
        self.assertEqual((self.flow.answers, self.problems()), ([], [{"item": "mqtt", "error": "Its secret is missing in the credentials file."}]))

    async def test_an_edit_is_not_undone_while_the_broker_does_not_answer(self):
        self.flow.state = "setup_retry"
        self.declare(mqtt())
        await self.start()
        self.assertEqual((self.runner.pending, self.runner.retry_timer.task), ([], None))
        self.data["broker"] = "other.invalid"
        await self.runner.attempt()
        self.assertEqual(self.data["broker"], "other.invalid")

    async def test_what_the_form_never_takes_is_not_valid(self):
        for broken in (mqtt({"certificate": "off"}), mqtt({"tls_version": "auto"}), mqtt(secrets=("client_key_password",)),
                       mqtt(options={"birth_message": {"payload": "on"}}), mqtt(options={"will_message": None})):
            with self.assertRaises(ValueError):
                self.panel.section.validate(json.dumps(broken).encode())

    async def test_a_removed_declaration_removes_the_entry(self):
        self.declare(mqtt())
        await self.start()
        self.declare({})
        await self.start()
        self.assertEqual((self.removed, self.runner.pending), (["example"], []))

    async def test_several_brokers_are_never_guessed(self):
        self.entries[:] = [SimpleNamespace(domain="mqtt", entry_id=name, data={"broker": name}, options={}, state="loaded") for name in ("a", "b")]
        self.declare(mqtt())
        await self.start()
        self.assertEqual([problem["error"] for problem in self.problems()], ["Multiple MQTT entries; no unique target."])

    async def test_an_export_has_the_broker_of_the_home_and_refuses_what_it_would_lose(self):
        self.declare(mqtt())
        await self.start()
        self.data.update(port=1999, keepalive=30)
        actual = await self.runner.actual()
        self.assertEqual(json.loads(actual["integrations"]), mqtt({"port": 1999, "keepalive": 30}))
        self.assertNotIn(b"invented-secret", actual["integrations"])
        self.panel.section.validate(actual["integrations"])
        # What was cleared or replaced in the home is not exported as declared.
        self.declare(mqtt({"username": "alice", "certificate": "auto"}))
        await self.start()
        del self.data["username"]
        self.data["certificate"] = "-----CA-----"
        actual = json.loads((await self.runner.actual())["integrations"])
        self.assertEqual(actual, mqtt({"port": 1999, "keepalive": 30}, secrets=("certificate", "password")))
        self.panel.section.validate(json.dumps(actual).encode())
        self.data["invented_field"] = 1
        self.assertIn("cannot be exported safely", str((await self.runner.actual())["integrations"]))


class MatterFlow:
    """Like HA: one form adds the server or gives the entry there is another address, only when the server answers."""

    def __init__(self, entries, first="manual"):
        self.entries, self.first, self.answers, self.aborted = entries, first, [], []
        self.answering = {"ws://matter.invalid:5580/ws", "ws://other.invalid:5580/ws"}

    async def async_init(self, _domain, context):
        assert context == {"source": "user"}
        return {"type": "form", "flow_id": "example", "step_id": self.first}

    async def async_configure(self, _flow_id, answer):
        self.answers.append(answer)
        if answer == {"use_addon": False}:
            return {"type": "form", "flow_id": "example", "step_id": "manual"}
        if answer["url"] not in self.answering:
            return {"type": "form", "flow_id": "example", "step_id": "manual", "errors": {"base": "cannot_connect"}}
        if self.entries:
            self.entries[0].data = answer
            return {"type": "abort", "reason": "reconfiguration_successful"}
        self.entries.append(matter_entry(answer["url"]))
        return {"type": "create_entry"}

    def async_abort(self, flow_id):
        self.aborted.append(flow_id)


def matter_entry(url, source="user"):
    return SimpleNamespace(domain="matter", entry_id="example", data={"url": url}, source=source)


def matter(host="matter"):
    return {"matter": {"url": f"ws://{host}.invalid:5580/ws"}}


class MatterTest(ContractCase):
    section, document = "integrations", "integrations.json"

    def setUp(self):
        super().setUp()
        self.issues, self.entries = Mock(), []
        self.flow = MatterFlow(self.entries)
        # Without a way to remove an entry: nothing may ask for it.
        self.hass = SimpleNamespace(is_stopping=False, state="running", bus=SimpleNamespace(async_listen=Mock()), config_entries=SimpleNamespace(
            flow=self.flow, async_entries=lambda domain: self.entries if domain == "matter" else []))
        self.panel = load_panel("integrations", stubs(self.issues))

    async def test_the_server_is_added_once(self):
        for first, answers in (("manual", 1), ("on_supervisor", 2)):
            with self.subTest(first=first):
                self.entries.clear()
                self.flow.first, self.flow.answers = first, []
                self.declare({})
                await self.start()
                self.declare(matter())
                await self.start()
                self.assertEqual(([entry.data for entry in self.entries], len(self.flow.answers)), ([matter()["matter"]], answers))
                await self.start()
                self.assertEqual((len(self.flow.answers), self.runner.pending), (answers, []))

    async def test_one_added_by_hand_is_left_as_it_is(self):
        self.entries.append(matter_entry("ws://matter.invalid:5580/ws", source="zeroconf"))
        self.declare(matter())
        await self.start()
        self.assertEqual((self.flow.answers, self.runner.pending, self.preserved()), ([], [], []))

    async def test_a_discovery_that_is_ignored_is_no_connection(self):
        self.entries.append(matter_entry("", source="ignore"))
        self.flow.entries = []
        self.declare(matter())
        await self.start()
        self.assertEqual(len(self.flow.entries), 1)

    async def test_a_server_that_does_not_answer_is_reported_and_tried_again(self):
        self.flow.answering.clear()
        self.declare(matter())
        await self.start()
        problem, = self.problems()
        self.assertIn("cannot connect to the Matter Server at ws://matter.invalid:5580/ws", problem["error"])
        self.assertEqual((self.entries, self.flow.aborted), ([], ["example"]))
        self.assertIsNotNone(self.runner.retry_timer.task)
        self.flow.answering.add("ws://matter.invalid:5580/ws")
        await self.runner.attempt()
        self.assertEqual((len(self.entries), self.problems(), self.runner.pending), (1, [], []))

    async def test_a_changed_address_is_set_and_an_edit_in_home_assistant_stays_until_then(self):
        self.declare(matter())
        await self.start()
        self.entries[0].data = {"url": "ws://edited.invalid:5580/ws"}
        await self.start()
        self.assertEqual(self.entries[0].data["url"], "ws://edited.invalid:5580/ws")
        self.assertEqual(json.loads((await self.runner.actual())["integrations"]), matter("edited"))
        self.declare(matter("other"))
        await self.start()
        self.assertEqual((self.entries[0].data, self.runner.pending), (matter("other")["matter"], []))
        self.assertEqual([json.loads(copy) for copy in self.preserved()], [matter("edited")])

    async def test_a_removed_declaration_leaves_the_connection(self):
        self.declare(matter())
        await self.start()
        self.declare({})
        await self.start()
        self.assertEqual((len(self.entries), self.runner.pending, self.preserved()), (1, [], []))

    async def test_several_connections_are_never_guessed(self):
        self.entries.extend([matter_entry("ws://a.invalid"), matter_entry("ws://b.invalid")])
        self.declare(matter())
        await self.start()
        self.assertIn("more than one Matter entry", self.problems()[0]["error"])
        self.assertEqual(self.flow.answers, [])

    def test_only_an_address_without_a_password_is_valid(self):
        self.panel.section.validate(json.dumps(matter()).encode())
        for broken in ({}, {"url": 1}, {"url": "http://matter.invalid"}, {"url": "ws://"}, {"url": "ws://matter.invalid:x"}, {"url": "ws://alice:invented@matter.invalid"},
                       {"url": "ws://matter.invalid", "other": 1}):
            with self.subTest(broken=broken), self.assertRaises(ValueError):
                self.panel.section.validate(json.dumps({"matter": broken}).encode())


if __name__ == "__main__":
    unittest.main()

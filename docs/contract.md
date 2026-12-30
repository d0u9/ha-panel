# The contract with the configuration repository

This is all a configuration repository needs to deploy `ha_panel`. Why it is designed so is in
[Startup and deployment](project.md#startup-and-deployment). [contracts/example](../contracts/example)
is a complete, invented contract; a test keeps it valid.

## Files

```
<contract>/                 read-only, outside /config so HA backups never hold it
  desired/<section>/...     one folder per section, as an export writes them
  credentials.json          {group: {name: secret}}, mode 0600
```

Every document but the layout has one shape, `{name: {field: value}}`:

| Section        | Document            | Named by                          | Secrets in `credentials.json`                                          |
| -------------- | ------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `accounts`     | `accounts.json`     | the login name                    | `accounts`: a password for every account                               |
| `areas`        | `areas.json`        | HA's area ID                      | None                                                                   |
| `labels`       | `labels.json`       | HA's label ID                     | None                                                                   |
| `devices`      | `devices.json`      | an identifier of your choice      | `esphome`, `xiaomi_miio`, `bthome`: a key or token by the device's MAC |
| `entities`     | `entities.json`     | `<domain>/<platform>/<unique ID>` | None                                                                   |
| `http`         | `http.json`         | `proxy`                           | None                                                                   |
| `integrations` | `integrations.json` | `mqtt`, `matter`                  | `mqtt`: every name its `secrets` list holds                            |
| `automations`  | `automations.json`  | its ID                            | None                                                                   |
| `scripts`      | `scripts.json`      | its ID                            | None                                                                   |
| `scenes`       | `scenes.json`       | its ID                            | None                                                                   |
| `environment`  | `layout.json`       | not a table: the floor plan       | None; the image it names lies beside it                                |

- `accounts` is required and names exactly one account with `group: owner`. The other groups are
  `admin`, `read-only` and `user`. On an existing installation it is the account HA already has as
  its owner; another one is refused.
- Every other section is optional. Without its folder a section is not managed.
- A label may have an `icon` and a `color`: the name of a color of HA's theme, such as `orange` or
  `deep-purple`, or `#rrggbb`. An area may have an `icon`.
- The `labels` of a device or an entity are those the contract adds. Others, added in HA, stay; an empty list or a
  removed device takes away only what the contract had declared before.
- `views` is the panel's own, local to an installation; a contract that has it is refused.
- An unknown section folder is refused, so a misspelt name cannot be ignored silently. Files directly
  in `desired/` are ignored: an export has some.
- An automation, script or scene has one field, `entry`: its body as YAML text, without the `id`, which is its name. It is
  text because the order of a mapping has a meaning: HA renders `variables` one after another, and many programs
  sort a mapping. Only the declared entries are changed in HA's files; the others, made in HA, stay. Tags such as
  `!secret` are refused, and a file of HA that has one is left alone.
- A device has a `ref`, the address HA finds it by: one `connection` or `identifier` pair, such as
  `{"connection": ["mac", "02:00:00:00:00:0a"]}`. No two devices have the same; the case of a MAC means nothing. The name of the
  device in the document may change: the address says which device it is.
- `name`, `area_id` and `labels` of a device say how HA shows it. With an `integration` HA also connects to it, and the
  other fields are the settings of that connection; the `ref` is then a MAC. Without one, as for a phone, HA only
  gets the name, area and labels once it knows the device.
- HA takes an MQTT certificate only by upload or as a file. For a new installation declare
  `certificate: auto` or the absolute paths `certificate_file`, `client_cert_file` and
  `client_key_file`; the names `certificate`, `client_cert` and `client_key` in `secrets` fit only
  where HA already holds the same text. `ws_headers` is a JSON object as text.
- `check` asks for the key of an ESPHome or Bluetooth device only when the device has `encrypted: true`:
  nothing else in the contract says that it needs one. Mark every encrypted device, or a missing key
  passes `check` and only shows in Repairs once HA runs. An `xiaomi_miio` device always needs its token.
- A device of the integration `esphome` may set `allow_actions`, `subscribe_logs` and, when it is a Bluetooth proxy,
  `bluetooth_scanning_mode`: `auto`, `active` or `passive`. Undeclared ones stay as HA has them. HA takes the first scanning mode
  from the firmware, and behind a passive proxy some sensors never send a new value; declare `auto` for them.
  Repairs shows a passive proxy whose mode is not declared, and a connected device that has no such mode.
- An encrypted BTHome sensor has `"integration": "bthome", "encrypted": true`; its key, 32 hexadecimal digits, stands under
  `bthome` in `credentials.json` by its MAC.
- The settings of `mqtt` are named by the step of HA's form that asks for them: `broker/broker`, `broker/port`,
  `options/discovery`.
- An entity without a unique ID is named by its entity ID and can only be `hidden`, in the panel. HA's unique ID of a phone's sensor starts
  with the phone's webhook ID, a secret that is another one after each registration. Write the phone's
  device ID in its place: `sensor/mobile_app/example-phone/battery_level`. The original form is refused.
- Removing a device from `devices`, or its `integration`, removes its entry from HA. Another device that answers at a declared
  address is reported and not tried again before the next start or change; HA then has an entry for it,
  which is yours to delete. HA takes a new ESPHome or BTHome key when it asks for one, once the old one
  no longer works.
- There is no format version. A contract in an older format is refused. So is a record in HA that an older release
  wrote: `ha_panel` then reports every section and changes nothing in HA.

## Settings

```yaml
ha_panel:
  title: Example
  users:
    alice: [environment]
  contract: /opt/ha_panel
```

`users` may be left out or empty; every account then sees the page that says to ask an administrator.

`contract` names the directory inside the container and replaces the earlier `desired` and
`credentials`, which HA now refuses. Without it the panel manages nothing. HA reads the contract at
start, so a changed one needs a restart.

## check

```
cd /config && python3 -m custom_components.ha_panel.check /opt/ha_panel
```

It exits with 0 for a valid contract, and with 1 and one reason per line on standard error for an
invalid one. It needs the HA image, the integration under `/config/custom_components/ha_panel` and the
contract, all of which may be read-only, and neither a running HA nor a network. Reasons name a
missing secret and never quote one. Whether an entity or device exists is not checked.

## import_export

```
python3 -m ha_panel.import_export <export.zip> <contract folder> <result.json> [--after <time>] [--mentions <file>]...
```

It brings what was changed in the home onto the present contract, and only that: a full export holds the contract the
home merged last, so an old name in it undoes no new one, and what the home does not have was either deleted
there or not deployed yet. The contract folder is only read. It needs Python and no other package. Outside
Home Assistant's image unpack the release package without its `__init__.py`, which needs Home Assistant, into a folder
`ha_panel` and run the command beside it. Take the release that made the export.

The result:

| Field             | Holds                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `documents`       | the whole new document of each section that changes                                                     |
| `present`         | the same documents as the contract has them now, laid out alike: what differs is all there is to write  |
| `files`           | for `environment`, the files to take from the export                                                    |
| `changes`         | each item of these, for a person                                                                        |
| `clashes`         | what the home and the contract both changed; `documents` has the contract's version, a person decides   |
| `unusedEntityIds` | IDs the home made up that nothing refers to; `--mentions` names more files that may                     |
| `unreadable`      | the sections the home could not tell, and why; they are left alone                                      |
| `notExported`     | what the home has and no export can hold                                                                |
| `exportedAt`      | when the export was made; give it as `--after` the next time, so that no older one undoes what followed |

Write `documents` where the contract comes from, make the contract again and run the command once more. A change
it still names comes from another place, such as a computed address, and is changed there. It exits with 0
also when there are clashes, and with 1 and the reason on standard error when there is no result.

## preflight

It belongs to the configuration repository and runs in the container before HA starts, every time:

1. If `/config/ha_panel/data/.applied.json` does not exist, the installation is new: run `check`, and
   when it fails keep HA from starting. If the file exists, skip this step; HA always starts then.
2. Create each missing seed file: `automations.yaml` with `[]`, `scripts.yaml` with `{}` and
   `scenes.yaml` with `[]`, in `/config`. Never replace an existing one.

`ha_panel` creates `.applied.json` once HA has an owner. Only its existence is part of this contract;
nothing else reads or writes the file.

## Onboarding

At the first start `ha_panel` creates the declared owner and completes HA's onboarding, with nothing
outside HA calling it. If that fails, the log says at which step, HA runs, and its own wizard is
the way to finish.

## Notifications

Problems are raised in HA's Repairs with the domain `ha_panel`; a failed setup is HA's own
notification. An automation in the configuration repository may forward both: issues are raised a few
seconds after HA started. `paused_version` means that `ha_panel` writes nothing to HA, because it was not
tested on this release; an administrator accepts it in Repairs, or a newer `ha_panel` release lists it.
Each issue says what to do. A `conflict_` issue lists the replaced values and offers to delete the kept copy.

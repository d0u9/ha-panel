# Regression tests on a real Home Assistant

The unit tests use an invented Home Assistant. These cases need a real one: they cover what only shows
with its timing, its files and its forms. The list says what to do and what must be true afterwards.
All of them passed on 2026-12-25 with Home Assistant 2026.12.3; the version cases name their own. None was repeated since
the documents of the contract got their present shape.

## When to run which

| Change                                                                                                  | Run                                             |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `onboard.py`, `installed.py`, `ha/onboarding.py`, `ha/accounts.py`                                      | P, N, K, W, V, C, A, R, D                       |
| `run.py`, `items.py`, `merge.py`, `reconcile.py`, `store.py`, `ha/home.py`, `ha/serve.py`, `serving.py` | Everything                                      |
| `ha/esphome.py`, `ha/connections.py`, `ha/flows.py`, `devices.py`                                       | E, B, I, X, D                                   |
| `ha/miio.py`, `ha/generic.py`                                                                           | I, B, X, D                                      |
| `ha/mqtt.py`, `mqtt_adapter.py`, `integrations.py`                                                      | M, X, D                                         |
| `ha/matter.py`, `matter_adapter.py`                                                                     | T, X, D                                         |
| `registry_policy.py`, `entity_policy.py` and their `ha/` modules                                        | C, S, R, D                                      |
| `pause.py`, `repairs.py`, `ha/release.py`, `ha/repairs.py`                                              | V                                               |
| `missing.py`, `ha/entities.py`                                                                          | C, S, R, D                                      |
| `http_policy.py`, `ha/proxy.py`                                                                         | P, N, C                                         |
| `import_export.py`                                                                                      | None: it runs outside HA                        |
| `native_yaml.py`, `ha/documents.py`                                                                     | C, D                                            |
| `controls.py`, `ha/switches.py`                                                                         | I13, C18                                        |
| A new Home Assistant release series                                                                     | Everything, before it is added to `tested.json` |
| `preflight` or the way the contract is mounted                                                          | P, N, C                                         |

## Setup

- The official container image, with the contract, `preflight` and the integration mounted read-only as
  [the contract](contract.md) describes, and a new, empty `/config` for each case.
- A container network without a way out, no published port, and invented data only. Never a home in use.
- Virtual ESPHome boards: the `host` platform of the ESPHome image compiles a program that speaks the
  real, encrypted protocol. Give it a `mac_address`, template sensors and a switch. One board needs two
  builds that differ only in the key.
- Virtual MQTT sensors: a mosquitto container and retained discovery messages.
- Home Assistant writes its files late: users and entries after one second, areas and Repairs after
  ten. Poll until an assertion holds, up to 100 seconds unless the case says otherwise. To assert that
  something does _not_ change, wait 14 seconds after the start and then compare.

## Assertions used by many cases

A case names these in capitals; each is true or false.

| Name            | Holds when                                                                                                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SETTLED         | The steps `user`, `core_config`, `analytics` and `integration` are done; every declared account exists, active, in its group; every declared area has its name and icon; the stable `trusted_proxies` equal the declared ones; `.applied.json` has `http` |
| ONE OWNER       | Exactly one user is owner and it is the declared one; there are as many users as declared accounts, without HA's own                                                                                                                                      |
| SIGN-IN         | Every declared account gets an access token with its password from the contract                                                                                                                                                                           |
| SAME            | Before and after are equal: accounts, areas, persons, proxy settings, the three YAML files, onboarding steps, config entries, tokens                                                                                                                      |
| QUIET           | The log of this start has no `Item changed` and no `Onboarding` record of `ha_panel`                                                                                                                                                                      |
| REPORTED(x)     | Repairs has the issue `unapplied_x` of `ha_panel`                                                                                                                                                                                                         |
| NOT REPORTED(x) | It has not; without `x`, it has no `unapplied_` issue at all                                                                                                                                                                                              |
| PRESERVED(x)    | `ha_panel/data/.conflicts/x/` has a copy; Repairs shows `conflict_x`                                                                                                                                                                                      |
| LIVE(v)         | The entity's state is the value `v` the device sends                                                                                                                                                                                                      |
| CLEAN LOG       | No password or key is in the log, and no `ERROR` record names `ha_panel`                                                                                                                                                                                  |

At the end of every group: CLEAN LOG. On 2026-12-25 it was checked in full in every group but S and R, there
for errors only.

## P: preflight

NOT STARTED holds when the container exits with a code other than 0, Home Assistant's service never
starts, `/config` holds nothing but the mounts, and the log has the given reason and no password.
P1 to P13 start on an empty `/config`.

| ID  | Purpose                                           | Do                                                                                      | Assert                                                                                             |
| --- | ------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| P1  | A home without an owner could be taken by anyone  | No account has the group `owner`                                                        | NOT STARTED: `accounts: Exactly one account must have the group owner, found 0.`                   |
| P2  | Ownership is never ambiguous                      | Two accounts have it                                                                    | NOT STARTED: `… found 2.`                                                                          |
| P3  | A mistyped group gives no rights by accident      | Group `root`                                                                            | NOT STARTED: `accounts: Invalid account configuration.`                                            |
| P4  | A damaged file is found before HA runs            | `accounts.json` is `{`                                                                  | NOT STARTED: `accounts: Invalid account configuration.`                                            |
| P5  | The one required section is required              | No `accounts` folder                                                                    | NOT STARTED: `accounts: This section is required.`                                                 |
| P6  | A mount that went wrong is noticed                | `desired` is empty                                                                      | NOT STARTED: `accounts: This section is required.`                                                 |
| P7  | Nobody is made without a password                 | The owner's password is missing                                                         | NOT STARTED: `credentials: accounts/<name> is missing.`                                            |
| P8  | An empty password is a missing one                | It is empty                                                                             | NOT STARTED: the same reason                                                                       |
| P9  | A damaged secrets file is named, never quoted     | `credentials.json` is `{`                                                               | NOT STARTED: `credentials: Credentials file is not JSON.`                                          |
| P10 | A misspelt section is not ignored silently        | `areas` is named `aeras`                                                                | NOT STARTED: `aeras: Unknown section.`                                                             |
| P11 | A device that cannot connect is found early       | No key for a device with `encrypted: true`                                              | NOT STARTED: `credentials: esphome/<mac> is missing.`                                              |
| P12 | A wrong proxy would lock everyone out             | `trusted_proxies` is `["nonsense"]`                                                     | NOT STARTED: `http: Invalid HTTP configuration.`                                                   |
| P13 | A setting HA never takes would fail for ever      | The broker has `tls_version`                                                            | NOT STARTED: `integrations: Invalid or unsupported integration configuration.`                     |
| P14 | A refused start leaves nothing behind             | Correct P1 and P7, start again                                                          | SETTLED, ONE OWNER, SIGN-IN                                                                        |
| P15 | A container that keeps restarting recovers        | Correct P1 while Docker restarts it                                                     | SETTLED, ONE OWNER, SIGN-IN without another command                                                |
| P16 | A broken contract never stops a home in use       | Remove the owner from the contract of an existing home, restart                         | HA starts; SAME; REPORTED(accounts)                                                                |
| P17 | A report ends with its cause                      | Correct P16, restart                                                                    | NOT REPORTED(accounts)                                                                             |
| P18 | HA starts in recovery mode without its seed files | Delete `scripts.yaml`, restart                                                          | It is `{}`; `automations.yaml` still has its automation                                            |
| P19 | A mistake is caught before anything is replaced   | Install a contract without an owner with the deployment's command                       | Exit code not 0; the installed files are the earlier ones; the container's start time is unchanged |
| P20 | A mount that is missing is noticed on a new home  | Mount an empty folder in place of `desired`, no secrets, or an empty integration folder | NOT STARTED for each; with the mount back: SETTLED, ONE OWNER, SIGN-IN                             |
| P21 | The same never stops a home in use                | As P20 on an existing home                                                              | HA starts; accounts and areas are unchanged                                                        |

## N: new installation

One start on an empty `/config`.

| ID  | Purpose                                       | Do                                                                                                                                               | Assert                                                                                                                           |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| N1  | The home is complete without a hand on it     | Start with a valid contract                                                                                                                      | SETTLED, ONE OWNER, SIGN-IN                                                                                                      |
| N2  | Onboarding leaves no trace                    | Look at the home after N1                                                                                                                        | One person, named as the owner; no refresh token with a client; every analytics preference is off; no `Login attempt` in the log |
| N3  | HA's own areas are not touched                | The same                                                                                                                                         | The areas are the declared ones and `kitchen` and `bedroom`; a declared `living_room` has the declared name and icon             |
| N4  | A new home has no edits, so no conflicts      | The same                                                                                                                                         | `.conflicts/` is empty                                                                                                           |
| N5  | The proxy costs one restart, not a loop       | Count `Home Assistant initialized`; keep a page of HA open from before the restart                                                               | Exactly 2; `http/config` has nothing pending, and no page asks to confirm the HTTP settings                                      |
| N6  | A fault of the network does not stop it       | Take the network away right after the start                                                                                                      | SETTLED, ONE OWNER, SIGN-IN                                                                                                      |
| N7  | A password or name is used exactly as written | Passwords with quotes, a backslash, `$`, backquotes, braces, other scripts, and a space at both ends; names with quotes, `<b>` and other scripts | Every account has the exact name; every account signs in                                                                         |
| N8  | Onboarding finds the web server where it is   | Another `server_port`; then a certificate for another host name                                                                                  | The four steps are done; every account exists; the owner is the declared one                                                     |

## K: killed or cut off

Kill the container at the moment, start it again and leave it. The assertions hold for every moment.
A person may be missing afterwards; that is accepted.

| ID  | Purpose                                                                              | Do                                                                                                                   | Assert                                                                                               |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| K1  | No moment of the first start is special                                              | 2 to 25 seconds after the start, about 20 moments                                                                    | SETTLED, ONE OWNER, SIGN-IN                                                                          |
| K2  | HA saves the owner's step before the owner. Lost then, the next account became owner | 0, 0.2, 0.5, 0.8, 1.1, 1.5, 2 and 2.6 seconds after the owner's password is saved                                    | SETTLED, ONE OWNER, SIGN-IN; above all the owner is the declared one                                 |
| K3  | HA saves areas late. Recorded too early, they never came back                        | 0, 0.5, 1.5, 3, 5, 8, 12, 20 and 40 seconds after `Onboarding completed`                                             | SETTLED, ONE OWNER, SIGN-IN; above all every declared area exists                                    |
| K4  | Recovery can be cut off too                                                          | As K2 and K3, and once more 14 seconds into the next start                                                           | SETTLED, ONE OWNER, SIGN-IN                                                                          |
| K5  | The same for a changed contract on a home in use                                     | 0, 2, 6, 11, 20 and 35 seconds after a removed account is deactivated                                                | The added area and account exist, the renamed area has its new name, the removed account is inactive |
| K6  | An orderly stop counts as saved                                                      | Stop after 0 and 3 seconds                                                                                           | As K5                                                                                                |
| K7  | What is applied is not applied again                                                 | After K5 and K6: delete the added area in HA, wait 40 seconds, restart                                               | The area does not exist                                                                              |
| K8  | An orderly stop in the middle of onboarding                                          | Stop 0, 0.5 and 1.5 seconds after the owner's password is saved, and 0, 2 and 6 seconds after `Onboarding completed` | SETTLED, ONE OWNER, SIGN-IN                                                                          |
| K9  | A lost home cut off again is not taken for the earlier one                           | Remove `.storage`, start, kill 0, 0.3 and 2 seconds after `Onboarding completed`                                     | SETTLED, ONE OWNER, SIGN-IN; above all every declared area and account exists                        |

## W: other ways in

| ID  | Purpose                                                             | Do                                                                                      | Assert                                                                                                                                  |
| --- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | Without a contract nothing is managed                               | No `contract` setting                                                                   | `/api/onboarding` answers with no step done; the wizard's four requests answer 200; then `.applied.json` exists                         |
| W2  | A failure leaves HA and its wizard usable                           | Set `onboarding_seconds` to 0.001, then finish the wizard as the declared owner         | HA runs; the log has `Onboarding not completed` with the step; the wizard answers 200; then SETTLED, ONE OWNER, SIGN-IN in the same run |
| W3  | Ownership is never transferred                                      | As W2, but the wizard makes another owner                                               | That one stays owner; the declared owner does not exist; REPORTED(accounts); the other accounts and areas exist                         |
| W4  | A home from before `ha_panel` is taken over                         | Onboard a home without `ha_panel`, add it with the contract                             | SETTLED, ONE OWNER, SIGN-IN; its automation is still in `automations.yaml`                                                              |
| W5  | The same with a different owner                                     | As W4, onboarded as somebody else                                                       | As W3                                                                                                                                   |
| W6  | Two programs may complete onboarding                                | Run another one 0, 1.5, 3, 4.5 and 6 seconds after the start                            | It ends with 0; SETTLED, ONE OWNER, SIGN-IN; no `Login attempt` in the log                                                              |
| W7  | A lost `.storage` is a new home, although the record says otherwise | Remove `.storage`, keep `ha_panel/data`, start                                          | SETTLED, SIGN-IN                                                                                                                        |
| W8  | Nothing of the earlier home is assumed                              | Empty `/config`, use a contract with other people                                       | SETTLED, SIGN-IN; the new owner is owner; the earlier one does not exist                                                                |
| W9  | Somebody else uses the wizard at the same time                      | Complete the wizard as another person 0, 0.3, 1 and 2.5 seconds after it can be reached | Exactly one owner. If it is the other person: REPORTED(accounts). If it is the declared one: the other person has no account            |

## V: versions

| ID  | Purpose                              | Do                                                                                                              | Assert                                                                                                    |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| V1  | Every supported release works        | New installation on the stable image, the release before it and the previous series                             | SETTLED, ONE OWNER, SIGN-IN; Repairs has `untested_version` exactly for a series that `tested.json` lacks |
| V2  | An upgrade loses no edit             | Rename an area in HA, wait 13 seconds, stop, start the same `/config` with the newer image                      | The area has the edited name; the accounts are equal; QUIET; `/api/onboarding` answers 404                |
| V3  | An untested release pauses the panel | On an installed home edit an area in HA and change the contract, remove this series from `tested.json`, restart | Nothing in HA changes; Repairs has `paused_version`, which can be fixed; the pages work.                  |
| V4  | Accepting ends the pause             | After V3 submit the fix in Repairs, then restart                                                                | The change applies, PRESERVED(areas); after the restart Repairs has only `untested_version`.              |
| V5  | A new installation is not paused     | New installation with this series removed from `tested.json`, then restart                                      | SETTLED both times; Repairs has `untested_version` and not `paused_version`.                              |
| V6  | An automation can forward issues     | Declare an automation triggered by `repairs_issue_registry_updated` for `ha_panel`, cause an issue, restart     | The automation ran after the restart.                                                                     |

## C: the contract or Home Assistant changes

In this order on one home. Install with the deployment's command.

| ID  | Purpose                                                  | Do                                                                                                                                                                                       | Assert                                                                                                                                                                                        |
| --- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | An unchanged contract does nothing                       | Restart                                                                                                                                                                                  | SAME, QUIET                                                                                                                                                                                   |
| C2  | Edits made in HA are the administrator's                 | In HA rename an area and a user, add and delete an area, add a user and an automation, change the owner's password. Then install the same contract, restart, and make the container anew | SAME after each of the three; the owner signs in with the password chosen in HA                                                                                                               |
| C3  | Only what changed is applied, and the contract wins      | Add an account, remove one, change a password, rename the edited area, add an area                                                                                                       | The removed account is inactive and cannot sign in; the added one signs in; the changed password works; the area has the contract's name, PRESERVED(areas); everything else from C2 stays     |
| C4  | A change can be taken back                               | Install the earlier contract                                                                                                                                                             | The removed account is active in its group and signs in; the added one is inactive; the added area is gone                                                                                    |
| C5  | Rights follow the contract                               | Make an account read-only, then a user again                                                                                                                                             | Its group is `read-only`, then `users`                                                                                                                                                        |
| C6  | One wrong line does not hand over the home               | Name another account as owner                                                                                                                                                            | The owner is unchanged and signs in; REPORTED(accounts)                                                                                                                                       |
| C7  | A report ends with its cause                             | Undo C6                                                                                                                                                                                  | NOT REPORTED(accounts)                                                                                                                                                                        |
| C8  | The contract's password is the last resort               | Change the owner's password in the contract                                                                                                                                              | The owner signs in with it, although another was chosen in HA                                                                                                                                 |
| C9  | A removal removes only what was declared                 | Remove an area                                                                                                                                                                           | It is gone; the area added in HA exists                                                                                                                                                       |
| C10 | Proxy settings can be changed later                      | Change `trusted_proxies`, then change it back                                                                                                                                            | The stable settings equal the contract each time                                                                                                                                              |
| C11 | A deletion in HA is an edit                              | Delete a declared account in HA, restart                                                                                                                                                 | It does not exist                                                                                                                                                                             |
| C12 | Automations, scripts and scenes change one by one        | In HA edit two declared automations and add one. Change one of the two in the contract, remove a declared script, then install                                                           | The changed one is the contract's and its edit is in `.conflicts/`; the other edit and the added one stay; the script is gone; HA runs what the files say.                                    |
| C13 | A file HA alone can read is left alone                   | Put a `!secret` value in `automations.yaml`, declare another automation, restart                                                                                                         | The file is unchanged, Repairs names the entry. Without the tag it applies within `retry_seconds`.                                                                                            |
| C14 | An interruption half way through the entries             | Declare 60 automations, change all but one and remove that one, kill HA after some `Item changed` records, start                                                                         | HA runs all as declared; `.conflicts/automations/` does not exist; the record has every entry                                                                                                 |
| C15 | Comments and undeclared entries survive the first change | Write an automation with comments by hand, declare another, start                                                                                                                        | Both run; `.conflicts/automations/` has the file with its comments                                                                                                                            |
| C16 | An upgrade from the release that replaced whole files    | Install that release, in HA edit a declared automation and add one, then run the present release                                                                                         | The contract is applied once more: the edit is in `.conflicts/`, the added one stays; the next start is QUIET                                                                                 |
| C17 | A kept copy can be understood and deleted                | Cause a conflict; read it in Repairs and Settings, then submit its fix                                                                                                                   | Both show time, reason, old and present value; nothing is deleted before the second confirmation; then the copy and the issue are gone. A read-only user's `repairs/list_issues` has no value |
| C18 | A disabled automation stays disabled                     | Disable a declared automation on the Automations page; restart, then install a contract that changes another one                                                                         | It is still disabled after each; its entry in `automations.yaml` is unchanged; the logbook names the user                                                                                     |

## E: ESPHome

Board 1 is encrypted, board 2 is not. Both send 21.5 as their temperature.

| ID  | Purpose                                                      | Do                                                                                                                                          | Assert                                                                                                              |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| E1  | A declared device needs no click                             | Board 1 runs during the installation                                                                                                        | LIVE(21.5); the device has the declared name and area                                                               |
| E2  | A device that is off is no fault, and needs no restart later | Board 2 is off during the installation; switch it on afterwards                                                                             | Before: NOT REPORTED. Within 150 seconds: declared name and area                                                    |
| E3  | A new device gets the rights it is declared to have          | `allow_actions` is false for board 1, true for board 2                                                                                      | `allow_service_calls` of the two entries is false and true                                                          |
| E4  | Edits made in HA stay                                        | In HA rename and move the device, name an entity and give it an icon; restart                                                               | All four values are the edited ones; LIVE(21.5)                                                                     |
| E5  | Entity settings reach HA                                     | Declare label, area and `hidden_by` of one entity, name and `new_entity_id` of another, and a setting of one that does not exist            | Each has its value; the entity of E4 keeps its name; the switch has a state under its new ID                        |
| E6  | What is no longer declared returns to the default            | Declare only `disabled_by`                                                                                                                  | Disabled and without a state; label, hidden and name are gone; the new entity ID stays                              |
| E7  | The contract wins for the field it changes, no further       | Rename the device in the contract                                                                                                           | It has the contract's name; its area is still the edited one; PRESERVED(areas)                                      |
| E8  | The order of a key change does not matter: contract first    | Declare the new key, restart; then give it to the board                                                                                     | Before the board has it: LIVE(21.5). Afterwards: the entry has the new key, LIVE(21.5), no flow is open             |
| E9  | The order does not matter: device first                      | Give the board a new key; then declare it                                                                                                   | Before: HA has a `reauth` flow. Afterwards: LIVE(21.5), no flow is open, name and area are unchanged                |
| E10 | A device can move                                            | New address on the board and in the contract                                                                                                | The entry has the new address; LIVE(21.5)                                                                           |
| E11 | A device that comes and goes is left alone                   | Switch the board off and on                                                                                                                 | Not LIVE, then LIVE(21.5); its name is unchanged                                                                    |
| E12 | A removal is complete, and so is a return                    | Remove board 2 from the contract, then declare it again                                                                                     | Its device is gone and board 1 stays; then name, area and `allow_service_calls` are as declared                     |
| E13 | Several changes at once do not block each other              | New key, address, name and `allow_actions` together                                                                                         | The entry has the new address, key and option; the device has the new name; LIVE(21.5); the area edited in HA stays |
| E14 | Half of E13 has happened on the device                       | Declare a new key and address; the board has only moved. Then give it the key                                                               | LIVE(21.5) with the old key; then the entry has the new key, LIVE(21.5), NOT REPORTED(devices)                      |
| E15 | One wrong key costs one device                               | New home, wrong key for board 1; then the right one                                                                                         | REPORTED(devices) and board 2 has its name; then board 1 has its name, NOT REPORTED(devices)                        |
| E16 | Another device is not taken for the declared one             | Declare board 1 at the address of board 2                                                                                                   | REPORTED(devices)                                                                                                   |
| E17 | A sensor that needs active scans sends new values            | Board 1 is a Bluetooth proxy whose firmware scans passively. Declare `bluetooth_scanning_mode: auto` for a new home; later declare `active` | The entry's option is `auto`, then `active`; `allow_service_calls` stays; LIVE(21.5); a restart is QUIET            |
| E18 | A scanning mode set in HA stays                              | Without a declaration set the mode to `active` in HA; restart                                                                               | The option is `active`                                                                                              |
| E19 | A passive proxy is not silent                                | Board 1 as in E17, its mode not declared; then choose Auto in HA                                                                            | Repairs has `passive_proxy_` with the name of the device; after the change it is gone, without a restart            |
| E20 | A mode that cannot be set says why                           | Declare a mode for a board that is no Bluetooth proxy; switch the board off and restart                                                     | REPORTED(devices) with what to do; while the board has never connected: NOT REPORTED                                |

## M: MQTT

The sensor has a temperature, a humidity and a battery entity.

| ID  | Purpose                                            | Do                                                                             | Assert                                                                                                                                            |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | A missing broker holds nothing back                | No broker during the installation                                              | REPORTED(integrations); the declared areas exist                                                                                                  |
| M2  | It connects by itself                              | Start the broker                                                               | Within 150 seconds the entry is `loaded`; then NOT REPORTED(integrations)                                                                         |
| M3  | Settings wait for their sensor                     | The sensor announces itself afterwards                                         | Device name and area, label, `hidden_by`, entity name, entity area and entity ID are as declared; LIVE(21.5), and LIVE(19.25) after a new reading |
| M4  | What is not declared is not touched                | Another sensor announces itself                                                | It exists; its name by the user and its area are empty                                                                                            |
| M5  | Edits made in HA stay                              | Rename the device, rename and show an entity in HA; restart                    | The three edited values                                                                                                                           |
| M6  | An outage changes no setting                       | Stop the broker, restart HA, start a broker without its memory, announce again | During: `unavailable`; name and label as before. After: LIVE(22), the edited name                                                                 |
| M7  | A sensor can go and return                         | Withdraw its announcement, restart, announce again                             | It is gone; then LIVE(23), the edited name, the label                                                                                             |
| M8  | The contract wins for what it changes              | Rename and move it, drop the settings of two entities                          | New name and area; the dropped entity area and name are empty; the entity ID stays                                                                |
| M9  | Broker settings can change                         | New password on both sides, then a new port                                    | LIVE after each; the device name is unchanged                                                                                                     |
| M10 | A wrong password does not cut a working connection | Declare a wrong password; then the right one                                   | REPORTED(integrations) and still LIVE; then NOT REPORTED(integrations)                                                                            |
| M11 | A removal is complete, and so is a return          | Remove the broker, then declare it again                                       | No MQTT entry; then LIVE, name and area as declared                                                                                               |
| M12 | Options reach HA                                   | Declare `birth_message` under `options`                                        | A subscriber receives the declared payload                                                                                                        |

## T: Matter Server

A Matter Server in a container beside HA; no Matter device is needed.

| ID  | Purpose                              | Do                                                                | Assert                                                                                   |
| --- | ------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| T1  | A missing server holds nothing back  | Declare its address, but do not start it; install                 | REPORTED(integrations) with the address and what to do; the declared areas exist         |
| T2  | It connects by itself                | Start the server                                                  | Within 150 seconds the entry is `loaded`; NOT REPORTED(integrations); a restart is QUIET |
| T3  | One added by hand is not added again | On another home add it in HA first, then declare the same address | One entry, the same as before; no `conflict_` issue                                      |
| T4  | Another address keeps the entry      | Declare a second name of the same server                          | The same `entry_id` with the new address                                                 |
| T5  | A removal leaves the connection      | Remove the declaration                                            | The entry is there                                                                       |

## B: Bluetooth sensors (BTHome, Inkbird)

An invented Bluetooth proxy speaks the ESPHome API and passes on invented advertisements; Home Assistant
does the rest itself.

| ID  | Purpose                                                      | Do                                                                       | Assert                                                                                           |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| B1  | A proxy that is off is no fault                              | The proxy is off during the installation                                 | NOT REPORTED(devices), NOT REPORTED(areas); the declared areas exist                             |
| B2  | A declared sensor needs no click                             | Switch the proxy on                                                      | Within 200 seconds a BTHome and an Inkbird sensor have their name and area, and so has the proxy |
| B3  | Readings pass                                                | Advertise a temperature, then another                                    | LIVE for both sensors, twice                                                                     |
| B4  | What is not declared is not taken                            | Advertise another BTHome sensor                                          | No device; HA offers it in a flow                                                                |
| B5  | Edits made in HA stay                                        | Rename a sensor in HA; restart                                           | The edited name; LIVE                                                                            |
| B6  | The contract applies what it changes                         | Declare one more sensor, another name and area, a label and an entity ID | Each has its value; the name edited in HA stays                                                  |
| B7  | An outage changes no setting                                 | Proxy off, restart HA, proxy on                                          | Off: name, area and label as before. On: LIVE                                                    |
| B8  | A removal removes one sensor                                 | Remove one from the contract                                             | Its device is gone; the others have their name and area                                          |
| B9  | A return is complete                                         | Declare it again                                                         | Name, area, label and entity ID as declared                                                      |
| B10 | A sensor that needs a key is reported and costs nothing else | Declare an encrypted BTHome sensor without `encrypted`                   | REPORTED(devices); LIVE for the others                                                           |
| B11 | With its key it needs no click                               | Declare it with `encrypted: true` and its key                            | Name and area as declared; LIVE; NOT REPORTED(devices)                                           |
| B12 | Nothing is lost by a crash                                   | Wait 40 seconds, kill, start                                             | As B9 and B11; LIVE                                                                              |
| B13 | A wrong key is reported and corrected                        | Declare a wrong key; then the right one                                  | REPORTED(devices), LIVE for the others; then LIVE, NOT REPORTED(devices)                         |
| B14 | A key can change                                             | New key on the sensor and in the contract                                | LIVE with the new key; name and area unchanged                                                   |
| B15 | `check` finds a missing key                                  | `encrypted: true` without a key                                          | Refused: `credentials: bthome/<mac> is missing.`                                                 |

## I: Xiaomi miio plug

An invented plug speaks the miio protocol with a token. Like a real one it does not answer a wrong token.

| ID  | Purpose                                                                         | Do                                                                 | Assert                                                                                                                  |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| I1  | A declared plug needs no click                                                  | New home with address and token                                    | Name and area as declared; the switch shows the plug's state                                                            |
| I2  | It really switches                                                              | Turn the switch on and off in HA                                   | The plug received `set_power` with `on`, then `off`; HA shows each                                                      |
| I3  | HA follows the plug                                                             | Change the plug's own state                                        | HA shows it within 60 seconds                                                                                           |
| I4  | Edits made in HA stay                                                           | Rename it in HA; restart                                           | The edited name                                                                                                         |
| I5  | An unplugged one is no fault                                                    | Unplug, restart HA, plug in                                        | `unavailable`, NOT REPORTED(devices), then its state; the name is unchanged                                             |
| I6  | A plug can move                                                                 | New address on both sides                                          | The entry has it; the state is read                                                                                     |
| I7  | A token can change                                                              | New token on both sides                                            | The entry has it; the state is read                                                                                     |
| I8  | Several changes at once do not block each other                                 | New token, address, name and area together                         | All four                                                                                                                |
| I9  | A wrong token does not cut a working connection                                 | Declare a wrong token; then the right one                          | REPORTED(devices), the entry keeps the working token and the state is read; then NOT REPORTED(devices)                  |
| I10 | A removal is complete, and so is a return                                       | Remove it, then declare it again                                   | No device; then name, area and state                                                                                    |
| I11 | Declared before it is plugged in                                                | Declare it while it is off; plug it in                             | REPORTED(devices), for a wrong token looks the same; then name, area and state without a restart, NOT REPORTED(devices) |
| I12 | Another plug is not taken for the declared one, nor connected again each minute | Declare a MAC at the address of another plug                       | `Another device answers at its address.`, once; unchanged after 75 seconds; the first plug works                        |
| I13 | The panel switches it, for those who may                                        | Switch it in the entity dialog as administrator; open it read-only | The plug received `set_power`, the logbook names the user; the read-only login sees history only                        |

## A: the phone app

The test registers as the app does and sends what the app sends.

| ID  | Purpose                                                                 | Do                                                                                                         | Assert                                                                                                                                    |
| --- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | A phone nobody has registered yet is no fault                           | Declare its name and area before it exists                                                                 | NOT REPORTED(devices)                                                                                                                     |
| A2  | It is recognised when it comes                                          | Sign in as the owner and register it                                                                       | Name and area as declared, without a restart; its battery sensor is LIVE                                                                  |
| A3  | It keeps reporting                                                      | Send a reading and a location                                                                              | LIVE; a `device_tracker` exists                                                                                                           |
| A4  | What is not declared is not touched                                     | Register another phone with another account                                                                | Its name by the user and its area are empty                                                                                               |
| A5  | Nobody has to sign in after a restart                                   | Rename the phone in HA; restart                                                                            | Both phones' refresh tokens are accepted; LIVE; the edited name                                                                           |
| A6  | Nor after a change that concerns others                                 | Add an account to the contract                                                                             | Both refresh tokens are accepted                                                                                                          |
| A7  | A new password does not sign the phone out                              | Change the second account's password in the contract                                                       | It signs in with the new password; its phone's refresh token is accepted                                                                  |
| A8  | A removed account is out                                                | Remove the second account                                                                                  | Its refresh token is refused, the owner's is accepted; the device remains. Known: HA still takes readings from its app                    |
| A9  | It can come back                                                        | Declare it again                                                                                           | It signs in with its password; readings go on. HA had ended the earlier sign-in for good                                                  |
| A10 | The app can be installed again                                          | Register the same phone again                                                                              | The same device with its name and area; LIVE                                                                                              |
| A11 | Nothing is lost by a crash                                              | Kill, start                                                                                                | LIVE; the refresh token is accepted                                                                                                       |
| A12 | The unique ID of a phone's sensor holds a secret that must not leave HA | Give the sensor a label by its device, `<device ID>/battery_level`; export; declare the original unique ID | It has the label; the export and the panel's document do not contain the webhook ID; `check` refuses the original form without quoting it |
| A13 | The label survives a new installation                                   | Use the same contract for a new home, register the phone there                                             | The new sensor has the label, although its webhook ID is another one                                                                      |

## S: names and references

`a`, `b` … are declared IDs.

| ID  | Purpose                                                         | Do                                                                              | Assert                                                                                                        |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| S1  | Names that change places do not wait for each other for ever    | Two areas, two labels, two devices with their areas, and two entity IDs swap    | Every object has its new value within 130 seconds                                                             |
| S2  | A chain and a freed name                                        | Areas and entity IDs move along; a new area and label take a removed one's name | Every object has its new value; the removed ones are gone; NOT REPORTED                                       |
| S3  | One bad reference costs one setting                             | Refer to areas and a label that do not exist                                    | REPORTED(devices), REPORTED(entities); another device and entity have their values                            |
| S4  | A reference is resolved when it can be                          | Create the area in HA                                                           | The device is in it, without a restart                                                                        |
| S5  | A deletion in HA is an edit until the contract changes the area | Delete a declared area in HA, restart; then rename it in the contract           | It does not exist and its device has no area; then it exists with the new name, and the device still has none |
| S6  | The panel changes only what was edited                          | In the panel change an area, add an area and a device name; restart             | Answer 204; the three values, also after the restart; the device of S5 is unchanged                           |
| S7  | Contract and panel share an object by field                     | The contract changes other fields of the same objects                           | Its values apply; those set in the panel stay                                                                 |
| S8  | A removal wins over a panel edit                                | The contract drops the area the panel had changed                               | It is gone; PRESERVED(areas); the area made in the panel exists                                               |
| S9  | Two administrators do not overwrite each other                  | Save with an old revision                                                       | Answer 412                                                                                                    |
| S10 | An export rebuilds the home                                     | Use the export, with the secrets, as the contract of a new home                 | `preflight` accepts it; the same areas, device name and area, entity ID, label and `hidden_by`                |
| S11 | Nothing waits for a retired device                              | Remove a device from the contract while HA does not have it                     | NOT REPORTED. Known limit: if it returns, it has the name HA remembers                                        |

## D: export and rebuild

**Purpose:** a home that is lost comes back from its export while its sensors stay on.

One home with 100 MQTT sensors of three entities each, 10 BTHome sensors behind a Bluetooth proxy, an
`xiaomi_miio` plug, two accounts, a floor plan and the proxy settings. 80 of the MQTT sensors are declared, the
others are not. After the installation edit in HA: names, areas and entity IDs of declared devices and
entities, an area's name, two automations; let two areas change names, one of them a default area of HA; delete an area; hide and label entities. Give five undeclared sensors
settings in the panel. Export. Delete the container and all of `/config`; the devices go on sending.
The export and the earlier `credentials.json` are the contract of a new home.

| ID  | Purpose                                           | Do                                                                                                                          | Assert                                                                                                                                                                                     |
| --- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | An export is complete and has no secret           | Export all                                                                                                                  | No `export-errors.json`; no password, key or token; `secrets-required` names each one needed; `check` accepts it with the credentials                                                      |
| D2  | The home is as before                             | Install, kill HA once the first devices are recorded, start                                                                 | Areas, labels, integrations, accounts, automations, and every declared device and entity equal the ones before; every sensor is LIVE                                                       |
| D3  | What refers to something made only in HA keeps it | Before the export create an area and a label in HA and give them to a declared device and entity                            | Both are in the export and in the new home; an area nothing refers to is not                                                                                                               |
| D4  | Sensors that are off are no fault                 | Ten declared ones are off during D2; switch them on                                                                         | Before: NOT REPORTED. Afterwards: as before the export, without a restart                                                                                                                  |
| D5  | What nobody declared does not come back           | Before the export name an undeclared sensor, and give a declared entity an undeclared icon in HA                            | Both have HA's default. This is the design: declare it in the panel or the contract to keep it. The entity ID of every entity of a declared device does come back, also one only set in HA |
| D6  | An export of the rebuilt home is the same         | Export again after D4, then restart                                                                                         | Every document has the same content; no `conflict_` issue; QUIET                                                                                                                           |
| D7  | A removed entity is not forgotten                 | In the rebuilt home delete a declared sensor of which only entity IDs are declared, and one with a name                     | Within 100 seconds one `removed_` issue names both; the first is not in an export, the second is; without its rule, or when the sensor returns, the issue is gone                          |
| D8  | A Bluetooth proxy scans as before                 | Before the export set the scanning mode of a passive proxy to `auto` in HA                                                  | The export has `bluetooth_scanning_mode: auto`, and so does the entry in the new home                                                                                                      |
| D9  | No option is lost in silence                      | Give a declared device's entry an option the panel does not know, leave another proxy passive without a declaration, export | `not-exported.json` and Settings name each device and option, not its value; the passive mode is not in `devices.json`                                                                     |

## R: random combinations

**Purpose:** find the combination nobody thought of. One home has 50 devices, 40 entities, 10 areas, 10
labels and 6 accounts. Each round changes a random part of them in HA and in the contract and lets some
devices disappear and return. Use several seeds of eight rounds; a failure prints the seed and the
history of the item.

**The model**, applied to every field of every item:

1. A field the contract changed since it was last applied has the contract's value.
2. A field no longer declared has HA's default, but an entity ID stays.
3. Any other field is as HA has it.
4. A removed area or label is gone; a removed account is inactive.
5. What was deleted in HA stays deleted until the contract changes it; then it is complete again.
6. A device that is away gets what is declared when it returns.

**Assert** that HA equals the model for every item, and that each active account signs in with the
password the model has and no inactive one does:

| ID  | When                                                     | Assert                                                                |
| --- | -------------------------------------------------------- | --------------------------------------------------------------------- |
| R1  | After the edits in HA                                    | Equal: the test itself works, and `ha_panel` does not undo an edit    |
| R2  | After a new contract and a restart                       | Equal                                                                 |
| R3  | After the missing devices returned                       | Equal, without a restart                                              |
| R4  | A round kills HA 45 seconds later                        | Equal, before anything else changes                                   |
| R5  | A round installs another contract at once                | Equal to the second one                                               |
| R6  | The `areas` folder is missing, or `areas.json` is broken | Equal to before; the next contract is compared with the last good one |

## X: not covered

Test these by hand with real hardware when their code changes: Matter, Inkbird models that need a
connection, plugs of other models than the invented one, discovery of ESPHome devices by mDNS, loss of WiFi, loss of power of the host, and
access through the reverse proxy.

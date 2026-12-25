# Beobachterrollen am Handy – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zuschauer bekommen am Handy automatisch eine Beobachterrolle; ihre Einträge und die HLW-Uhr erscheinen nur im Debriefing des Instruktors.

**Architecture:** Der Hub verwaltet je Szenariodurchlauf eine Runde (Rollen, Einträge) und verteilt sie über einen eigenen WebSocket `/observe`, getrennt von `/sim` und `/hub`. Das Handy hat eine eigene Seite mit Warteschlange für WLAN-Ausfälle. Der Instruktor meldet den Rundenstand, rechnet Einträge in Gerätezeit um und wertet die HLW über eine gemeinsame Funktion aus.

**Tech Stack:** TypeScript, Vite, Vitest; Python, FastAPI, unittest; eigener CDP-Treiber für Browser-Tests. Keine neuen Pakete.

**Spec:** [`docs/superpowers/specs/2026-12-25-beobachterrollen-design.md`](../specs/2026-12-25-beobachterrollen-design.md)

## Global Constraints

- Code, Kommentare, Testnamen, Commits: Englisch. Oberflächentexte und Doku: Deutsch.
- Beobachtungstext nie in `/hub`, `/sim`, `/api/stage`, Aufnahme-Markern, PDF, Teilnehmeransicht, Diagnose-Paket oder auf fremden Handys.
- Handys sehen nie den Szenarionamen und ändern nie Patient, Szenario oder Gerät.
- Grenzen: 200 Zeichen je Eintrag, 60 Einträge je Handy (HLW-Uhr zusätzlich 200 Tipps), 60 Handys je Runde, 5 Nachrichten je Sekunde.
- Rollen-Kennungen: `lead` (Regie), `good` (Gute Fee), `talk` (Papagei), `clock` (HLW-Uhr).
- Handyseite läuft über `http`: kein `crypto.randomUUID`, kein Wake Lock. Build-Ziel bleibt Safari 14. Tasten mindestens 44 px, ab 360 px Breite, hell und dunkel.
- Texte vom Handy nur als Textknoten ausgeben, nie `innerHTML`.
- Instruktor-Oberfläche nach `docs/UI_INSTRUKTOR.md`, nur vorhandene Bausteine; nichts verschiebt sich.
- Vor jedem Commit `npm run check`. Einmalig vorher: `npm ci`; `python -m venv apps/resqsim-hub/.venv` und dort `requirements.txt` und `requirements-dev.txt` installieren.

## Review Focus

1. **Handy war gesperrt oder offline, während die nächste Runde begann:** alte wartende Einträge landen nicht in der neuen Runde (Task 2, Task 4).
2. **Szenario endet, während das Handy offline ist:** Einträge mit Zeitpunkt vor dem Ende werden noch angenommen (Task 2).
3. **Instruktor lädt die Seite neu oder der Monitor startet neu:** Einträge bleiben, Zeitpunkte verschieben sich nicht, keine neue Runde (Task 6).
4. **HLW-Uhr wurde vergessen oder nie angetippt:** Schalter gilt; „verwerfen“ wirkt in Kennzahlen, Themen und Szenen gleich (Task 7).
5. **Nächstes Szenario wird vorbereitet, während das letzte Debriefing noch offen ist:** dessen Beobachtungen bleiben sichtbar (Task 6).

## Nachrichten auf `/observe`

Alle Zeiten in ms. Der Hub ist die einzige Uhr; `ago` = wie lange der Tipp her ist.

| Richtung | Nachricht |
|---|---|
| Handy → Hub | `{hello:"observer", key?}` · `{put:{round,id,kind,text,ago}}` · `{del:{round,id}}` · `ping` |
| Hub → Handy | `{you:{key,role,round,state,elapsed}, items:[{id,kind,text,ago}]}` · `{ack:id}` · `{reject:id}` · `{full:true}` |
| Instruktor → Hub | `{hello:"instructor"}` · `ping` |
| Hub → Instruktor | `{now, round, counts:{lead,good,talk,clock}, items:[{id,phone,role,kind,text,t}]}` (immer vollständig) |

`role`, `round`, `elapsed` sind `null` ohne Runde. `state`: `idle | prep | run | ended`. `kind`: `good | improve | note | on | off`.

---

### Task 1: Gemeinsame Rollen und Typen

**Files:**
- Create: `packages/web-shared/src/observers.ts`, `packages/web-shared/test/observers.test.ts`
- Modify: `apps/instructor/src/debriefModel.ts` (Konstante `OBSERVERS` entfernen), `apps/instructor/src/debriefUi.ts`, `apps/instructor/src/scenarioUi.ts` (Import)

**Interfaces – Produces:**
```ts
export type ObserverRole = 'lead' | 'good' | 'talk' | 'clock';
export type ObsKind = 'good' | 'improve' | 'note' | 'on' | 'off';
export type RoundState = 'idle' | 'prep' | 'run' | 'ended';
export interface RoleInfo { id: ObserverRole; role: string; task: string; look: string[]; say: string }
export const OBSERVERS: RoleInfo[];      // the three existing entries, unchanged
export const CPR_CLOCK: RoleInfo;
export const roleInfo: (id: ObserverRole) => RoleInfo;
export interface PhoneItem { id: string; kind: ObsKind; text: string; ago: number }
export interface PhoneState { key: string; role: ObserverRole | null; round: string | null; state: RoundState; elapsed: number | null }
export interface HubItem { id: string; phone: string; role: ObserverRole; kind: ObsKind; text: string; t: number }
export interface HubObservers { now: number; round: string | null; counts: Record<ObserverRole, number>; items: HubItem[] }
```

`CPR_CLOCK`: role „HLW-Uhr“, task „Pausen der Thoraxkompressionen stoppen“, look „Schau nur auf die Hände.“, „Kompressionen beginnen: Hände drauf“, „Jede Unterbrechung: Hände weg“, say „„Die längste Pause war … – was war da los?““

- [ ] **Step 1: Test schreiben:** `OBSERVERS.map(o => o.id)` ist `['lead','good','talk']`; `roleInfo('clock').role` ist `'HLW-Uhr'`; `OBSERVERS` enthält `clock` nicht (Plenum-Karten bleiben drei).
- [ ] **Step 2:** `npx vitest run test/observers.test.ts` in `packages/web-shared` → FAIL (Modul fehlt).
- [ ] **Step 3:** Datei anlegen, Konstante verschieben, Importe umstellen.
- [ ] **Step 4:** `npm run typecheck && npm test` → PASS.
- [ ] **Step 5: Commit** `feat(web-shared): share observer roles between phone and instructor`

### Task 2: Runde, Rollen und Einträge im Hub

**Files:**
- Create: `apps/resqsim-hub/resqsim_hub/observers.py`, `apps/resqsim-hub/tests/test_observers.py`

**Interfaces – Produces:**
```python
class ObserverRounds:
    def __init__(self, path: Path, clock: Callable[[], int] = now_ms) -> None: ...   # loads path if present
    def set_round(self, rid: str, state: str, arrest: bool) -> None: ...  # state: prep | run | ended
    def close(self, rid: str) -> bool: ...                                # False: another round is open
    def join(self, key: str | None) -> str | None: ...                    # phone key (new one if unknown); None = full
    def leave(self, key: str) -> None: ...
    def put(self, key: str, rid: str, iid: str, kind: str, text: str, ago: int) -> bool: ...
    def delete(self, key: str, rid: str, iid: str) -> bool: ...
    def phone_view(self, key: str) -> dict[str, Any]: ...                 # {"you": …, "items": […]}
    def instructor_view(self) -> dict[str, Any]: ...                      # {"now", "round", "counts", "items"}
```
Die Klasse ist reine Logik ohne WebSocket. `key` ist geheim (`secrets.token_urlsafe(16)`), `phone` in `instructor_view` eine eigene kurze Kennung. `counts` zählt verbundene Handys.

Regeln:
- `set_round` mit derselben `rid` ändert nur den Stand, Rückschritte (`run` → `prep`, `ended` → `run`) werden ignoriert. Neue `rid` löscht alte Einträge, vergibt Rollen neu und vergisst Handys, die nicht verbunden sind.
- Rollen für verbundene Handys sofort, für andere beim `join`. Gezählt werden Handys, die verbunden oder höchstens 60 s weg sind.
- Reihenfolge: bei `arrest` zuerst `clock`, wenn keine Uhr verbunden oder höchstens 60 s weg ist; dann die am seltensten besetzte Rolle aus `lead, good, talk`. Die Rolle der Vorrunde wird übersprungen. Bei Gleichstand gewinnt die Rolle, die im Kreis `lead → good → talk → lead` auf die Vorrolle folgt (ohne Vorrolle: `lead` zuerst); sonst bliebe bei drei Handys in der zweiten Runde eine Rolle leer.
- Die `clock` bekommt beim Rundenwechsel das erste verbundene Handy, das sie zuletzt nicht hatte; hatten alle oder gibt es nur eines, das erste.
- `put` erlaubt neue Einträge, wenn `started - 2000 <= t <= (ended or now)`. Existiert `iid` schon für dieses Handy, ändert sich nur der Text. `on`/`off` nur für `clock`, `good`/`improve` nur für die übrigen, `note` für alle.
- `iid` muss `[A-Za-z0-9_-]{8,24}` entsprechen, `ago` ganzzahlig 0 bis 6 h; Text wird getrimmt und auf 200 Zeichen gekürzt.
- Nach jeder Änderung speichern; Datei defekt oder fehlt = leer starten. `close` löscht die Datei.

- [ ] **Step 1: Tests schreiben** (Klasse `TestRounds`, Uhr als veränderbare Variable):
  - `test_first_phone_gets_cpr_clock_in_arrest`: `arrest=True`, 4 Handys → Rollen `clock, lead, good, talk`.
  - `test_no_clock_without_arrest`: 4 Handys → `lead, good, talk, lead`.
  - `test_thirty_phones_are_spread_evenly`: `arrest=True`, 30 → eine Uhr, die übrigen Rollen je 9 bis 10.
  - `test_role_survives_reload` und `test_next_round_changes_role` (3 Handys, zwei Runden: kein Handy behält die Rolle, alle drei Rollen sind wieder besetzt; mit `arrest` wechselt auch die HLW-Uhr).
  - `test_spare_clock_after_60_s`: Uhr weg, neues Handy nach 59 s → nicht `clock`, nach 61 s → `clock`; das erste kehrt zurück und bleibt `clock`.
  - `test_round_never_goes_back`: `ended`, dann `run` → Stand bleibt `ended`.
  - `test_time_comes_from_the_hub`: Uhr 100 000, `ago=4000` → `t == 96_000`.
  - `test_late_item_after_end_is_accepted`: Ende bei 100 000, bei 160 000 `ago=70_000` → `True`; `ago=10_000` → `False`.
  - `test_item_of_old_round_is_rejected`, `test_prep_accepts_nothing`, `test_kind_must_fit_role`.
  - `test_resend_does_not_duplicate`: zweimal gleiche `iid` → ein Eintrag, Zeitpunkt unverändert, Text neu.
  - `test_other_phones_items_are_out_of_reach`: `delete` und `put` mit fremder `iid` ändern den fremden Eintrag nicht; `phone_view` enthält nur eigene.
  - `test_limits`: 61. Notiz → `False`, 201. Tipp → `False`, 61. Handy → `None`, 300 Zeichen → 200.
  - `test_restart_keeps_round` (zweite Instanz mit gleichem Pfad) und `test_close_deletes_file`.
- [ ] **Step 2:** `npm run test:py` → FAIL (`No module named 'resqsim_hub.observers'`).
- [ ] **Step 3:** `observers.py` umsetzen.
- [ ] **Step 4:** `npm run test:py && npm run lint:py` → PASS.
- [ ] **Step 5: Commit** `feat(hub): add observer rounds with roles and notes`

### Task 3: Kanal `/observe`, Zugang und Links

**Files:**
- Modify: `resqsim_hub/observers.py` (Klasse `ObserverChannel`), `context.py`, `routes/live.py`, `routes/system.py`, `access.py`, `tunnel.py`, `setup_tools.py` (`ROLE_NAME`: `"observer": "Beobachter"`)
- Test: `tests/test_observers.py`, `tests/test_access.py`, `tests/test_store.py` (`test_share_links`)

**Interfaces:**
- Consumes: `ObserverRounds`, `ws_level`, `ws_by_token`, `client_meta` aus `relay.py`.
- Produces: `ObserverChannel(rounds)` mit `handle(ws)`, `push()`, `kick() -> int`, `page_clients()`, `on_change`; `ctx.observers`; `PUT /api/observers/round` mit `{id, state, arrest}`; `DELETE /api/observers/round/{id}`; `share_links(...)["observer"]`.

Festlegungen:
- `required_level`: Pfade `observers…` → `INSTRUCTOR`. Damit greift auch die Regel „nur das steuernde Gerät“.
- `/observe` selbst bleibt `VIEWER`. `hello:"instructor"` unter Stufe `INSTRUCTOR`: schließen mit Code 4403.
- Ein Handy darf je Verbindung nur einmal `hello` senden. Zweite Verbindung mit demselben `key` ersetzt die erste.
- Mehr als 5 Nachrichten je Sekunde werden verzögert verarbeitet, nicht verworfen (sonst geht nach WLAN-Ausfall etwas verloren).
- Nach Annahme: `ack`, dann `push()` an Instruktoren. Rundenwechsel: jedes Handy bekommt sein `phone_view`.
- `presence()` und `push_presence()` zählen `ctx.observers.page_clients()` mit; Neue Sitzung ruft `observers.kick()`.
- `share_links`: `f"{base}/observer.html"` mit `?key=` wie beim Publikum. `{id}`/`state` ungültig → 400.

- [ ] **Step 1: Tests schreiben** (Aufbau wie `tests/test_control.py`, `client(None)` = Publikum):
  - `test_viewer_cannot_listen_as_instructor`: Verbindung endet mit 4403, keine `items` empfangen.
  - `test_viewer_and_watching_instructor_cannot_set_round`: 401 bzw. 403; steuerndes Gerät 200.
  - `test_note_reaches_instructor_only`: zwei Handys, eines sendet „geheim-42“; Instruktor erhält den Text; `/hub`-Zustand, `/api/info`, das zweite Handy und `/api/system/diagnostics.zip` enthalten `geheim-42` nicht.
  - `test_burst_after_reconnect_is_kept`: 20 `put` hintereinander → 20 `ack`.
  - `test_malformed_messages_are_ignored`: `[]`, `"x"`, `{"put":5}`, `{"put":{"ago":"a"}}` → Verbindung lebt, danach gültiges `put` → `ack`.
  - `test_presence_counts_observers`: zwei Handys → `presence()["observer"] == 2`.
  - `required_level("PUT", "/api/observers/round") == INSTRUCTOR`, `required_level("GET", "/observer.html") == VIEWER`; `share_links` um `observer` ergänzt.
- [ ] **Step 2:** `npm run test:py` → FAIL.
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** `npm run test:py && npm run lint:py` → PASS.
- [ ] **Step 5: Commit** `feat(hub): connect observer phones over /observe`

### Task 4: Handyseite

**Files:**
- Create: `apps/audience/observer.html`, `apps/audience/src/observer.ts`, `apps/audience/src/observerModel.ts`, `apps/audience/test/observerModel.test.ts`
- Modify: `apps/audience/package.json` (`"test": "vitest run"`), `vite.config.ts`

**Interfaces:**
- Consumes: Typen und `roleInfo` aus Task 1, Nachrichten von oben.
- Produces:
```ts
export interface LocalItem { id: string; kind: ObsKind; text: string; at: number; sent: boolean }   // at: phone clock
export class ObserverModel {
  constructor(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, now: () => number);
  readonly you: PhoneState | null;
  readonly items: readonly LocalItem[];       // oldest first
  receive(msg: unknown): void;                // you/items, ack, reject, full
  hello(): object;                            // {hello:'observer', key?}
  add(kind: ObsKind, text?: string): string | null;   // null unless state is 'run'
  edit(id: string, text: string): void;       // also allowed when 'ended'
  remove(id: string): void;
  next(): object | null;                      // next unsent put/del; one in flight at a time
  retry(): void;                              // connection lost: in-flight message becomes unsent
  clock(): { on: boolean | null; since: number | null };  // on null = no compression yet
  elapsed(at: number): number | null;         // scenario time of an item
  readonly waiting: number;
}
```

Festlegungen:
- Speicher-Schlüssel `resqsim.observer`. Kennung der Einträge: 8 Zufallsbytes als Hex aus `crypto.getRandomValues`.
- Neue Runde im `you`: Einträge und Warteschlange löschen, `key` behalten. Gleiche Runde: Server-Einträge und wartende zusammenführen.
- Seite: `/observer.html`; bei Verbindungsverlust alle 2 s neu verbinden, zusätzlich sofort bei `visibilitychange` und `online`; `ping` alle 25 s.
- `vite.config.ts`: `PAGES['observer.html']`; Proxy-Schlüssel **`'^/observe(\\?|$)'`** mit `ws: true` (einfaches `/observe` würde auch `/observer.html` umleiten).
- Texte: „Gleich geht es los“, „Deine Rolle“, „Gelungen“, „Ansprechen“, „Stichwort (freiwillig)“, „Erste Kompression“, „Hände weg“, „Hände drauf“, „Letzten Tipp zurücknehmen“, „wird gesendet“, „Nur der Instruktor sieht deine Einträge.“, bei `full`: „Alle Plätze sind belegt.“
- Tastenbeschriftung der Uhr: `on === null` → „Erste Kompression“, `true` → „Hände weg“, `false` → „Hände drauf“ mit laufender Pausenzeit.
- Nach „Gelungen“/„Ansprechen“ springt der Fokus nicht automatisch ins Textfeld (Tastatur würde die Tasten verdecken); das Feld gehört zum letzten Eintrag.

- [ ] **Step 1: Tests schreiben:**
  - `keeps the tap time while offline`: Tipp bei 1000, `next()` bei 9000 → `put.ago === 8000`.
  - `sends one at a time and resends after a lost connection` (ohne `ack` liefert `next()` null; nach `retry()` dieselbe `id`).
  - `drops waiting items when a new round begins`.
  - `survives a reload`: neues Modell mit gleichem Speicher → `waiting` und `key` gleich.
  - `takes no taps before the start or after the end` (`add` → null), `edits text after the end`.
  - `edit of an unsent item sends once with the last text`; `remove of an unsent item sends nothing`.
  - `clock starts with first compression and can undo a tap`: `on === null` → `add('on')` → `true` → `add('off')` → `false` → `remove` des letzten → `true`.
  - `reject removes the item`.
- [ ] **Step 2:** `npx vitest run` in `apps/audience` → FAIL.
- [ ] **Step 3:** Modell umsetzen → Tests PASS.
- [ ] **Step 4:** Seite und Vite-Eintrag umsetzen. `npm run build:web` → `dist/web/observer.html` vorhanden.
- [ ] **Step 5:** Bildschirmfotos 360 × 640 und 390 × 844, hell und dunkel, für alle fünf Zustände und die HLW-Uhr ansehen: nichts abgeschnitten, Tasten ≥ 44 px.
- [ ] **Step 6: Commit** `feat(audience): add observer page for phones`

### Task 5: QR-Code in der Zentrale

**Files:**
- Modify: `apps/center/src/connect.ts`, `apps/center/src/connectModel.ts`
- Test: `apps/center/test/connectModel.test.ts`

**Interfaces – Produces:** `Role` zusätzlich `'observer'`; `visibleRoles(only: Role | null, all: readonly Role[]): Role[]` in `connectModel.ts`; `isPublicRole(r: Role): boolean` (true für `audience`, `observer`). `Role` wandert dafür nach `connectModel.ts`.

Festlegungen: Eintrag „Beobachter“, Hinweis „Handys im Plenum“, nach „Publikum“. Kein Sitzungs-Schlüssel im Link, kein „Identifizieren“. Beamer-Text: „Beobachten am eigenen Handy“ / „QR-Code scannen – du bekommst automatisch eine Rolle für die Übung.“ In der Einzelansicht der Karte „Publikum“ stehen beide Zeilen; die erste Berührung wählt den QR-Code, ↗ öffnet.

- [ ] **Step 1: Tests schreiben:** `visibleRoles('audience', …)` → `['audience','observer']`; `visibleRoles('monitor', …)` → `['monitor']`; `visibleRoles(null, …)` → alle; `isPublicRole('observer')` true, `isPublicRole('instructor')` false.
- [ ] **Step 2:** `npx vitest run` in `apps/center` → FAIL.
- [ ] **Step 3:** Umsetzen; alle Stellen mit `=== 'audience'` in `connect.ts` prüfen (Schlüssel, Beamer, Bühne; der Ton bleibt nur beim Publikum).
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run e2e -- center` → PASS.
- [ ] **Step 5: Commit** `feat(center): show a QR code for observers`

### Task 6: Beobachtungen beim Instruktor

**Files:**
- Create: `apps/instructor/src/observerModel.ts`, `apps/instructor/src/observerLink.ts`, `apps/instructor/test/observer.test.ts`
- Modify: `instructor.ts`, `scenarioUi.ts`, `debriefModel.ts`, `debriefUi.ts`, `videoUi.ts` (nur falls der Titel dort festgelegt ist), bei neuem Baustein zuerst `docs/UI_INSTRUKTOR.md`

**Interfaces:**
- Consumes: `HubObservers`, `HubItem`, `roleInfo` (Task 1); `PUT`/`DELETE /api/observers/round` (Task 3).
- Produces:
```ts
// observerModel.ts (pure)
export interface Observation { id: string; phone: string; role: ObserverRole; kind: ObsKind; text: string; at: number }  // device time
export interface ObsRound { id: string; scId: string; startedAt: number | null; items: Observation[] }
export interface ObsStore { rounds: ObsRound[] }                // newest first, at most 2
export type Stage = 'none' | 'prep' | 'run' | 'ended';
export function followRound(s: ObsStore, stage: Stage, scId: string, startedAt: number | null, newId: () => string): { store: ObsStore; close: string | null };
export function takeItems(s: ObsStore, m: HubObservers, tNow: number): ObsStore;
export function observationsFor(s: ObsStore, d: DebriefData): Observation[];   // round with d.startedAt
export function isArrestScenario(sc: Scenario): boolean;        // a phase with rhythm VF or ASY, or pulse === false
// debriefModel.ts
DebriefData.obs?: Observation[];
timeline(d, { instr?, info?, obs? }); Moment.kind additionally 'obs'
```

Festlegungen:
- `followRound`: Vorbereitung eröffnet eine Runde (`startedAt: null`), dasselbe Szenario behält sie; Start bindet `startedAt` oder eröffnet eine neue; `prep` → `none` schließt sie; `ended` → `none` (Übung abgeschlossen) schließt und leert alles. Fremde Runden werden nie geschlossen.
- `takeItems`: nur Einträge der eigenen Runde. `at = tNow - (m.now - item.t)` beim ersten Empfang, danach bleibt `at`; Text wird aktualisiert, fehlende Einträge entfallen.
- `observerLink.ts`: Speicher `resqsim.instructor.observers`; sendet den Stand bei Änderung und nach jedem Verbinden; nur wenn der Hub da ist und das Gerät steuert (nicht bei `body.watch`).
- `obs` wird in `instructor.ts` an `scen.debriefData()` gehängt, nie in `events`.
- Zustände je Eintrag in `DebriefNotes.ticks`: `od:<id>` besprochen, `oh:<id>` ausgeblendet. Ausgeblendetes fehlt auch in der Zeitachse. Zeilen der HLW-Uhr (`on`/`off`) erscheinen nicht als Einträge.
- Zeitachse: Schalter „Beobachter“ neben „Instruktor-Eingriffe“, Standard aus. Wiedergabe mit Titel „Beobachtung“.
- Plenum-Reiter und Instruktor-Infos: eine Zeile „Beobachter am Handy: Regie 2 · Gute Fee 1 · Papagei 1 · HLW-Uhr 1“, bei null „noch keine – QR-Code in der Zentrale“. Zeile immer vorhanden, ohne Hub ausgeblendet.

- [ ] **Step 1: Tests schreiben:**
  - `followRound`: Vorbereitung → Start behält die `id`; Start ohne Vorbereitung erzeugt eine; Neuladen mit gleichem `startedAt` erzeugt keine; Vorbereitung des nächsten Szenarios behält die vorige Runde als zweite; Abschluss leert; `none` ohne eigene Runde liefert `close: null`.
  - `takeItems`: `now` 50 000, `t` 46 000, `tNow` 9 000 → `at` 5 000; nochmals mit `tNow` 500 → `at` bleibt 5 000; fremde Runde ändert nichts; gelöschter Eintrag verschwindet.
  - `isArrestScenario`: Szenario „Kammerflimmern nach Brustschmerz (ALS)“ true, „Apfelbaum: Asthmaanfall im Garten“ laut seinen Phasen (im Test aus den Phasen begründen).
  - `observations never leave the instructor view`: `DebriefData` mit Beobachtung „geheim-42“ → `timeline(d)`, `topics`, `facts`, Szenenvorschläge ohne den Text; `timeline(d,{obs:true})` enthält ihn.
- [ ] **Step 2:** `npx vitest run` in `apps/instructor` → FAIL.
- [ ] **Step 3:** Modell umsetzen → PASS.
- [ ] **Step 4:** Verbindung und Anzeige umsetzen; `dataKey` in `debriefUi.ts` um Anzahl, Texte und Zustände der Beobachtungen erweitern. Teilnehmeransicht und `noteSections()` bleiben unverändert.
- [ ] **Step 5:** `npm run check && npm run e2e -- debrief scenario theme` → PASS.
- [ ] **Step 6: Commit** `feat(c3sim): show observer notes in the instructor debriefing`

### Task 7: HLW-Zeiten aus einer Quelle

**Files:**
- Create: `apps/instructor/src/cprTiming.ts`, `apps/instructor/test/cprTiming.test.ts`
- Modify: `debriefModel.ts` (`facts`, `topics`), `sceneModel.ts` (`vitalScenes`), `scenarioUi.ts` (Vitalwerte), `debriefUi.ts` („HLW-Uhr verwerfen“), `test/debrief.test.ts`

Die Szenenvorschläge fürs Video werten dieselben Pausen aus. Sie müssen mitziehen, sonst widersprechen sie den Kennzahlen.

**Interfaces:**
- Consumes: `Observation` (Task 6), `ARREST`, `VitalSample`.
- Produces:
```ts
export interface Span { from: number; to: number }
export interface CprTiming {
  source: 'clock' | 'switch'; onset: number; arrestMs: number;
  firstAt: number | null; delayMs: number; noFlowMs: number;
  pauses: Span[]; longestMs: number; share: number;   // share = compression time / arrestMs
}
export function cprTiming(d: DebriefData): CprTiming | null;     // null without cardiac arrest
export function vitalDue(last: VitalSample | undefined, p: Pick<VitalSample, 'pulse' | 'rhythm' | 'cpr'>, now: number, everyMs: number): boolean;
DebriefData.clockOff?: boolean;   // from ticks['clock:off']
```

Festlegungen:
- Stillstand = Abschnitte mit `ARREST` aus den Vitalwerten; Lücken zwischen Messwerten zählen wie in `timeBelow` höchstens 30 s.
- Kompressionen aus der Uhr (`on`/`off`, gleiche Tipps hintereinander ignorieren), sonst aus `VitalSample.cpr`. Bei mehreren Uhren die mit dem längsten Zeitraum vom ersten bis zum letzten Tipp. Kein `on` oder `clockOff` → Schalter.
- Alles auf den Stillstand beschneiden. Pausen zählen erst nach der ersten Kompression. Beginn vor dem Stillstand → `delayMs` 0.
- Kennzahlen: „HLW begonnen“ (`nach 0:12`), „HLW-Pausen“ (`3 · längste 0:14`), „HLW-Anteil“ (`82 %`, Hinweis „Ziel > 80 %“). Hinweis immer mit „von Hand gestoppt“ bzw. „laut Instruktor-Schalter“. „Ohne Puls“ behält nur die Dauer.
- Schwellen in `topics` und `sceneModel` unverändert. Titel neu: „Kaum Unterbrechungen der Kompressionen“. Im Text der HLW-Themen steht die Quelle.
- `vitalDue`: sofort bei Änderung von `pulse`, `rhythm` oder `cpr`, sonst nach `everyMs`.

- [ ] **Step 1: Tests schreiben** (Stillstand 10 s bis 110 s, Vitalwerte alle 5 s, Uhr in s):
  - `on 20, off 50, on 60, off 80, on 85` → `source clock`, `delayMs 10_000`, Pausen 10 s und 5 s, `longestMs 10_000`, `noFlowMs 25_000`, `share 0.75`.
  - `on 5` vor dem Stillstand → `delayMs 0`, `share 1`.
  - Pause läuft beim Szenarioende noch → zählt bis zum Ende des Stillstands.
  - Puls kehrt zurück, danach `off` → keine Pause.
  - keine Uhr, nur `off`-Tipps oder `clockOff` → `source switch` und Werte aus dem Schalter.
  - zwei Uhren → die mit dem längeren Zeitraum.
  - kein Stillstand → `null`.
  - `vitalDue`: 1 s nach dem letzten Wert, `cpr` geändert → true; unverändert → false; nach 5 s → true.
  - `debrief.test.ts`: Titel „Kaum Unterbrechungen der Kompressionen“; neuer Test: vergessener Schalter, Uhr mit durchgehenden Kompressionen → kein Thema „Keine Thoraxkompressionen“ und keine Szene `cpr:none`.
- [ ] **Step 2:** `npx vitest run` in `apps/instructor` → FAIL.
- [ ] **Step 3:** Umsetzen und alle drei Verbraucher auf `cprTiming` umstellen; danach darf `s.cpr` außerhalb von `cprTiming.ts` nur noch in `noFlowMs` vorkommen. `noFlowMs` samt Test entfernen, wenn es nicht mehr gebraucht wird.
- [ ] **Step 4:** `npm run check && npm run e2e -- debrief` → PASS.
- [ ] **Step 5: Commit** `feat(c3sim): measure CPR pauses with the observer clock`

### Task 8: Ganzer Weg und Doku

**Files:**
- Create: `e2e/suites/observers.mjs`
- Modify: `e2e/run.mjs` (`ALL`, nach `debrief`), `e2e/README.md`, `docs/CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/TEST_PLAN.md`, `apps/resqsim-hub/README.md`, `README.md`, `CLAUDE.md` (Adresse `/observer.html`)

- [ ] **Step 1: Suite schreiben.** Wie `video.mjs` nur mit `BASE` auf einen Hub, sonst „übersprungen“. Seiten: Monitor, Instruktor, Publikum, zwei Handys (390 × 844). Prüfen:
  1. vor der Runde „Gleich geht es los“; nach Vorbereitung von „Kammerflimmern nach …“ genau eine HLW-Uhr, Tasten gesperrt, kein Szenarioname auf der Seite
  2. nach dem Start: Eintrag „geheim-42“, HLW-Uhr on/off
  3. Verbindung eines Handys trennen, tippen, verbinden → Eintrag kommt mit dem Zeitpunkt des Tipps an (± 1 s)
  4. Neuladen des Handys → gleiche Rolle und Einträge
  5. Debriefing zeigt Eintrag und „von Hand gestoppt“; „verwerfen“ → „laut Instruktor-Schalter“
  6. „geheim-42“ fehlt in Teilnehmeransicht und Publikumsseite
  7. Abschluss → Handys wieder „Gleich geht es los“, ohne Einträge
- [ ] **Step 2:** Hub mit eigenem Datenordner starten, `BASE=http://127.0.0.1:8123 npm run e2e -- observers` → alle Prüfungen ✓.
- [ ] **Step 3:** Doku ergänzen; Testzahlen in `TEST_PLAN.md` nach dem tatsächlichen Lauf.
- [ ] **Step 4:** `npm run check` und `npm run e2e -- observers debrief scenario theme center fit` → PASS.
- [ ] **Step 5: Commit** `docs: describe observer roles` (Suite vorher als `test(hub): cover observer roles end to end`)

**Bleibt beim Menschen:** Probelauf mit echtem iPhone und Android-Handy in einem Training.

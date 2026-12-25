/**
 * Observer roles for the audience: roles, questions and phrases (phone page and instructor), and the messages on the
 * hub's /observe channel (resqsim_hub/observers.py). All times in ms; the hub is the only clock (`ago` = time since the tap).
 */
export type ObserverRole = 'lead' | 'good' | 'talk' | 'clock';
/** on/off: chest compressions started/stopped (CPR clock only) */
export type ObsKind = 'good' | 'improve' | 'note' | 'on' | 'off';
export type RoundState = 'idle' | 'prep' | 'run' | 'ended';
export interface RoleInfo { id: ObserverRole; role: string; task: string; look: string[]; say: string }

/** Beobachtungsaufgaben für das Plenum (vor dem Szenario verteilen, im Debriefing abfragen) */
export const OBSERVERS: RoleInfo[] = [
  {
    id: 'lead', role: 'Regie', task: 'Rollenverteilung im Team',
    look: ['Wer hat die Führung übernommen?', 'Waren die anderen gute Teammitglieder?', 'Wurden Unsicherheiten ausgesprochen und Handlungen überprüft?'],
    say: '„Die Führung hat für mich … übernommen.“ · „Noch klarer wäre das Team für mich gewesen, wenn …“',
  },
  {
    id: 'good', role: 'Gute Fee', task: 'Was besonders gut gelungen ist',
    look: ['Stärken', 'strukturiertes Arbeiten', 'gute Ideen', 'wertschätzender Umgang'],
    say: '„Das solltet ihr unbedingt beibehalten, weil …“ · „Besonders gut hat mir … gefallen.“',
  },
  {
    id: 'talk', role: 'Papagei', task: 'Kommunikation im Team (CRM)',
    look: ['Closed Loop', 'früh Hilfe angefordert', 'Merkhilfen verwendet', 'vorausschauend, Prioritäten angepasst'],
    say: '„Besonders gelungen fand ich …“ · „Noch übersichtlicher wäre es, wenn …“',
  },
];

/** One phone measures what can be seen without sensors: the pauses of the chest compressions (only with cardiac arrest) */
export const CPR_CLOCK: RoleInfo = {
  id: 'clock', role: 'HLW-Uhr', task: 'Pausen der Thoraxkompressionen stoppen',
  look: ['Schau nur auf die Hände.', 'Kompressionen beginnen: Hände drauf', 'Jede Unterbrechung: Hände weg'],
  say: '„Die längste Pause war … – was war da los?“',
};
export const roleInfo = (id: ObserverRole): RoleInfo => OBSERVERS.find((o) => o.id === id) ?? CPR_CLOCK;

export const OBS_LABEL: Record<ObsKind, string> = { good: 'Gelungen', improve: 'Ansprechen', note: 'Notiz', on: 'Hände drauf', off: 'Hände weg' };

/** Hub → phone */
export interface PhoneItem { id: string; kind: ObsKind; text: string; ago: number }
export interface PhoneState { key: string; role: ObserverRole | null; round: string | null; state: RoundState; elapsed: number | null }
/** Hub → instructor (always complete) */
export interface HubItem { id: string; phone: string; role: ObserverRole; kind: ObsKind; text: string; t: number }
/** `opened`: when the hub opened the round (hub time) */
export interface HubObservers { now: number; round: string | null; opened?: number | null; counts: Record<ObserverRole, number>; items: HubItem[] }

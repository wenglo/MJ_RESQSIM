/**
 * Zentrale · Aufbau-Profile: einen fertigen Aufbau (Kameras mit Zugangsdaten, Mikrofone mit Kanälen, Reihenfolge)
 * unter einem Namen speichern und beim nächsten Mal mit einem Klick laden. Gespeichert wird im Hub
 * (data/profiles), Zugangsdaten verlassen den Laptop nicht.
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, ProfileInfo } from '@resqsim/web-shared/hub';
import { Action, askText, confirmDo, modal, toast } from './ui';

const KIND: Record<string, string> = { onvif: 'IP-Kamera', rtsp: 'RTSP-Kamera', test: 'Testbild', usb: 'USB-Kamera', mic: 'Mikrofon' };
const CH: Record<string, string> = { '': 'beide Kanäle', left: 'links', right: 'rechts' };
const day = (ms: number | null) => ms ? new Date(ms).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';

export async function listProfiles() {
  return api<ProfileInfo[]>('/api/profiles');
}

/** Dialog: Profile wählen und laden, aktuellen Aufbau speichern, Profile löschen */
export async function openProfiles(opts: { current: string | null; hasSetup: boolean; onChange: () => void }) {
  let list = await listProfiles().catch(() => [] as ProfileInfo[]);
  let sel = list.find((p) => p.name === opts.current)?.id ?? list[0]?.id ?? null;
  const picker = h('div', { class: 'profiles', role: 'radiogroup', 'aria-label': 'Aufbau-Profile' });
  const detail = h('div', { class: 'pdetail' });

  function render() {
    picker.replaceChildren(...(list.length ? list.map((p) => {
      const cams = p.items.filter((i) => i.kind !== 'mic').length;
      const mics = p.items.length - cams;
      const b = h('button', { class: `prof${p.id === sel ? ' sel' : ''}`, role: 'radio', 'aria-checked': String(p.id === sel), type: 'button' },
        h('b', {}, p.name), h('small', {}, `${cams} Kamera${cams === 1 ? '' : 's'} · ${mics} Mikrofon${mics === 1 ? '' : 'e'}`),
        h('small', { class: 'when' }, p.used_ms ? `zuletzt ${day(p.used_ms)}` : `gespeichert ${day(p.saved_ms)}`));
      b.addEventListener('click', () => { sel = p.id; render(); });
      return b;
    }) : [h('p', { class: 'note' }, 'Noch kein Profil gespeichert. Richte Kameras und Mikrofone ein und speichere den Aufbau unten – beim nächsten Training genügt dann ein Klick.')]));
    const p = list.find((x) => x.id === sel);
    detail.replaceChildren(...(p ? [
      h('div', { class: 'phead' }, h('b', {}, `Was „${p.name}“ einrichtet`), h('span', { class: 'sp' }),
        btn('Löschen', () => confirmDo('Profil löschen?', `„${p.name}“ wird gelöscht. Der aktuelle Aufbau bleibt.`, 'Löschen', async () => {
          await api(`/api/profiles/${p.id}`, 'DELETE');
          list = await listProfiles();
          sel = list[0]?.id ?? null;
          void openProfiles(opts);
        }), 'btn small')),
      h('ul', {}, ...p.items.map((i) => h('li', {}, h('b', {}, i.name),
        h('small', {}, [KIND[i.kind] ?? i.kind, i.kind === 'mic' ? CH[i.channel] ?? '' : i.ip, i.model].filter(Boolean).join(' · '))))),
      h('p', { class: 'note' }, 'Nach dem Laden prüft der Startklar-Check, ob alles da ist. Hat eine Kamera eine neue Adresse, bietet ihre Kachel „Neue Adresse suchen“ an.'),
    ] : []));
  }
  render();

  const load = async () => {
    const p = list.find((x) => x.id === sel);
    if (!p) return false;
    const go = async () => {
      try {
        await api(`/api/profiles/${p.id}/load`, 'POST');
        toast(`Profil „${p.name}“ geladen`);
        opts.onChange();
      } catch (e) { toast((e as Error).message); }
    };
    if (opts.hasSetup) {
      confirmDo('Aktuellen Aufbau ersetzen?', `Die eingerichteten Kameras und Mikrofone werden durch „${p.name}“ ersetzt.`, 'Profil laden', go, 'primary');
      return true;
    }
    await go();
    return true;
  };
  const save = () => askText('Aufbau als Profil speichern', 'Name', opts.current ?? '', async (name) => {
    try {
      await api('/api/profiles', 'POST', { name });
      toast(`Profil „${name}“ gespeichert`);
      opts.onChange();
    } catch (e) { toast((e as Error).message); return false; }
  });

  const actions: Action[] = [{ label: 'Schließen' }];
  if (opts.hasSetup) actions.push({ label: 'Aktuellen Aufbau speichern …', run: () => { save(); return true; } });
  if (list.length) actions.push({ label: 'Profil laden', kind: 'primary', run: load });
  modal('Aufbau-Profile', [h('div', { class: 'pgrid' }, picker, detail)], actions, true);
}

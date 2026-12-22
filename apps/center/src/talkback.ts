/**
 * Center · "Durchsage" block in the microphones area: where the instructor's announcements go (speaker at the Pi in
 * the simulation room) and a test chime to check the setup without a microphone. The talk button itself is in the
 * instructor (push-to-talk).
 */
import { btn, h } from '@resqsim/web-shared/dom';
import { api, HubState } from '@resqsim/web-shared/hub';
import { suggestTalkback, TALKBACK_EXAMPLE, talkbackUrlOk } from './talkbackModel';
import { toast } from './ui';

export function buildTalkback() {
  const fUrl = h('input', { placeholder: TALKBACK_EXAMPLE, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Adresse des Lautsprechers' }) as HTMLInputElement;
  const state = h('small');
  const msg = h('div', { class: 'msg' });
  const say = (text: string, cls = 'note') => msg.replaceChildren(text ? h('div', { class: cls }, text) : '');
  let target: string | null = null;
  let edited = false;
  fUrl.addEventListener('input', () => { edited = true; });

  const saveBtn = btn('Speichern', () => void save(), 'btn small primary');
  const testBtn = btn('Probe-Gong', () => void test(), 'btn small');
  const offBtn = btn('Aus', () => void save(''), 'btn small');

  async function save(value = fUrl.value.trim()) {
    if (value && !talkbackUrlOk(value)) { say(`Adresse des Lautsprechers, z. B. ${TALKBACK_EXAMPLE}`, 'err'); return; }
    try {
      const r = await api<{ target: string | null }>('/api/talkback', 'PUT', { target: value });
      edited = false;
      if (!r.target) fUrl.value = '';
      say(r.target ? 'Gespeichert. Mit „Probe-Gong“ prüfen, ob es im Simulationsraum zu hören ist.' : 'Durchsagen aus.', 'ok');
    } catch (e) { say((e as Error).message, 'err'); }
  }

  async function test() {
    testBtn.disabled = true;
    say('Sende Gong an den Lautsprecher …');
    try {
      const r = await api<{ message: string }>('/api/talkback/test', 'POST');
      say(r.message, 'ok');
      toast('Probe-Gong gesendet');
    } catch (e) { say((e as Error).message, 'err'); }
    finally { testBtn.disabled = !target; }
  }

  const el = h('div', { class: 'talk' },
    h('h3', { class: 'sub' }, 'Durchsage (Voice of God)'),
    h('p', { class: 'note' }, 'Der Instruktor spricht über die Sprechtaste im Instruktor, ein Lautsprecher am Raspberry Pi im '
      + 'Simulationsraum spielt es ab (Einrichtung: scripts/pi/README.md, Abschnitt 4). Funktioniert, wenn der Instruktor auf '
      + 'diesem Laptop läuft oder über den öffentlichen Zugang – im lokalen Netz geben Browser das Mikrofon nur über https frei.'),
    h('div', { class: 'line' }, h('i', { class: 'dot wait' }), state),
    h('div', { class: 'pairWide' }, h('label', { class: 'field' }, h('span', {}, 'Lautsprecher (Adresse)'), fUrl), saveBtn),
    h('div', { class: 'acts' }, testBtn, offBtn),
    msg);

  return {
    el,
    update(st: HubState) {
      target = st.talkback?.target ?? null;
      const dot = el.querySelector('.dot') as HTMLElement;
      dot.className = `dot ${target ? 'ok' : 'wait'}`;
      state.textContent = target ? `Durchsagen gehen an ${target}` : 'Noch kein Lautsprecher eingetragen – Durchsagen aus';
      testBtn.disabled = !target;
      offBtn.disabled = !target;
      if (!edited && document.activeElement !== fUrl) fUrl.value = target ?? suggestTalkback(st.cameras);
    },
  };
}
